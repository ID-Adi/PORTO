import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, mock, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { Hono } from "hono";
import { createAuth } from "../../auth/create-auth.js";
import * as schema from "../../db/schema/index.js";
import type { sendMail } from "../../lib/mailer.js";
import { isAdmin } from "../../shop/permissions.js";
import { createAccountRoutes } from "../account.js";

process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("hex");
process.env.BETTER_AUTH_URL = "http://localhost:4002";
process.env.ADMIN_EMAIL = "admin@example.org";
const pg = new PGlite();
const db = drizzle(pg, { schema });
const auth = createAuth(db);
type Mail = Parameters<typeof sendMail>[0];
const mails: Mail[] = [];
const app = new Hono();
app.route("/api/account", createAccountRoutes(db, auth, async mail => {
  if (mail.to.startsWith("fail")) throw Error("SMTP unavailable for " + mail.to);
  mails.push(mail);
}));
app.all("/api/auth/:path{.+}", c => auth.handler(c.req.raw));

const logged: string[] = [];
for (const level of ["log", "info", "warn", "error"] as const) {
  mock.method(console, level, (...values: unknown[]) => { logged.push(values.map(String).join(" ")); });
}
before(() => migrate(db, { migrationsFolder: "src/db/migrations" }));
after(() => pg.close());

const headers = { Origin: "http://localhost:3000", "Content-Type": "application/json" };
const post = (path: string, body: object, cookie = "", extra = {}) => app.request("http://localhost:4002/api/" + path, {
  method: "POST", body: JSON.stringify(body), headers: { ...headers, cookie, ...extra },
});
const cookies = (response: Response) => response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
const signIn = (email: string, password: string) => post("auth/sign-in/email", { email, password });
const signedIn = async (cookie: string) => Boolean(await auth.api.getSession({ headers: new Headers({ cookie }) }));
const create = (email: string, password = first) => auth.api.signUpEmail({ body: { email, password, name: "Demo" } });
const codeOf = (mail: Mail) => mail.text.match(/^\d+$/m)![0];
const settle = () => new Promise(resolve => setTimeout(resolve, 150));
const mailTo = (to: string) => mails.filter(mail => mail.to === to);
const first = "first/pass123", second = "second+pass456", third = "third*pass789";

test("change password checks the old one, applies the length rule and signs out other sessions", async () => {
  const email = "change@example.org";
  await create(email);
  const cookie = cookies(await signIn(email, first)), other = cookies(await signIn(email, first));
  const send = (currentPassword: string, newPassword: string, session = cookie) =>
    post("account/change-password", { currentPassword, newPassword }, session);

  assert.equal((await send(first, second, "")).status, 401);
  const wrong = await send(third, second);
  assert.equal(wrong.status, 400);
  assert.deepEqual(await wrong.json(), { error: "Password saat ini salah." });
  assert.equal((await send(first, "short12")).status, 400);
  assert.equal((await send(first, "x".repeat(129))).status, 400);
  assert.equal((await send(first, first)).status, 400);
  assert.equal(await signedIn(other), true);

  const changed = await send(first, second);
  assert.equal(changed.status, 200);
  assert.equal(await signedIn(cookies(changed)), true);
  assert.equal(await signedIn(cookie), false);
  assert.equal(await signedIn(other), false);
  assert.equal((await signIn(email, first)).status, 401);
  assert.equal((await signIn(email, second)).status, 200);
  assert.equal(mailTo(email).length, 1);
  assert.equal(mailTo(email)[0].fromName, "pawa.my.id");
});

test("wrong current passwords are rate limited", async () => {
  await create("guess@example.org");
  const cookie = cookies(await signIn("guess@example.org", first));
  const guess = () => post("account/change-password", { currentPassword: third, newPassword: second }, cookie);
  for (let n = 0; n < 10; n++) assert.equal((await guess()).status, 400);
  assert.equal((await guess()).status, 429);
});

test("a mail failure does not undo or hide a successful change", async () => {
  await create("fail-notice@example.org");
  const cookie = cookies(await signIn("fail-notice@example.org", first));
  assert.equal((await post("account/change-password", { currentPassword: first, newPassword: second }, cookie)).status, 200);
});

test("reset code is single use, signs out every session and never reveals an account", async () => {
  const email = "reset@example.org";
  await create(email);
  const cookie = cookies(await signIn(email, first));
  const answers = [];
  for (const address of [" RESET@Example.org ", "nobody@example.org", "fail-nobody@example.org"]) {
    const response = await post("account/reset-code", { email: address });
    answers.push([response.status, await response.text()]);
    assert.equal((await post("account/reset-code", { email: address })).status, 429);
  }
  assert.deepEqual(answers[1], answers[0]);
  assert.deepEqual(answers[2], answers[0]);
  await settle();
  assert.equal(mailTo("nobody@example.org").length, 0);

  const code = codeOf(mailTo(email)[0]);
  assert.match(code, /^\d{8}$/);
  const send = (body: object) => post("account/reset-password", { email, code, newPassword: second, ...body });
  assert.equal((await send({ newPassword: "short12" })).status, 400);
  assert.equal((await send({ code: "00000000" })).status, 400);
  assert.equal((await send({ email: "nobody@example.org" })).status, 400);
  assert.equal((await send({})).status, 200);
  assert.equal((await send({ newPassword: third })).status, 400);
  assert.equal(await signedIn(cookie), false);
  assert.equal((await signIn(email, first)).status, 401);
  assert.equal((await signIn(email, second)).status, 200);
});

test("reset codes expire and die after five wrong guesses", async () => {
  for (const [email, spoil] of [
    ["expired@example.org", () => db.update(schema.verification).set({ expiresAt: new Date(0) })],
    ["guessed@example.org", async () => {
      for (let n = 0; n < 5; n++) await post("account/reset-password", { email: "guessed@example.org", code: "00000000", newPassword: second });
    }],
  ] as const) {
    await create(email);
    await post("account/reset-code", { email });
    await settle();
    const code = codeOf(mailTo(email)[0]);
    await spoil();
    assert.equal((await post("account/reset-password", { email, code, newPassword: second })).status, 400);
    assert.equal((await signIn(email, first)).status, 200);
  }
});

test("email verification needs the session that owns the address and never blocks sign-in", async () => {
  const email = "verify@example.org";
  await create(email);
  await create("stranger@example.org");
  const response = await signIn(email, first);
  assert.equal(response.status, 200);
  const cookie = cookies(response), stranger = cookies(await signIn("stranger@example.org", first));
  const verified = async () => (await db.select().from(schema.user).where(eq(schema.user.email, email)))[0].emailVerified;

  assert.equal((await post("account/verify-code", {})).status, 401);
  assert.equal((await post("account/verify-code", {}, cookie)).status, 200);
  assert.equal((await post("account/verify-code", {}, cookie)).status, 429);
  const code = codeOf(mailTo(email)[0]);
  assert.match(code, /^\d{6}$/);
  assert.equal((await post("account/verify-email", { code }, stranger)).status, 400);
  assert.equal((await post("account/verify-email", { code: "000000" }, cookie)).status, 400);
  assert.equal(await verified(), false);
  assert.equal((await post("account/verify-email", { code }, cookie)).status, 200);
  assert.equal(await verified(), true);
  assert.equal((await post("account/verify-email", { code }, cookie)).status, 400);
  assert.deepEqual(await (await post("account/verify-code", {}, cookie)).json(), { ok: true, verified: true });

  await create("fail-verify@example.org");
  const failing = cookies(await signIn("fail-verify@example.org", first));
  assert.equal((await post("account/verify-code", {}, failing)).status, 503);
});

test("nobody can take the admin address through a request", async () => {
  const email = "admin@example.org";
  const web = new Headers(headers);
  await assert.rejects(auth.api.signUpEmail({ headers: web, body: { email, password: first, name: "Demo" } }));
  await assert.rejects(auth.api.signUpEmail({ headers: web, body: { email: "ADMIN@example.org", password: first, name: "Demo" } }));

  await create("customer@example.org");
  const cookie = cookies(await signIn("customer@example.org", first));
  for (const [path, body] of [
    ["auth/change-email", { newEmail: email }], ["auth/update-user", { email }], ["auth/update-user", { role: "admin" }],
    ["auth/sign-up/email", { email, password: first, name: "Demo" }],
  ] as const) assert.notEqual((await post(path, body, cookie)).status, 200);
  const ctx = await auth.$context;
  const [customer] = await db.select().from(schema.user).where(eq(schema.user.email, "customer@example.org"));
  await assert.rejects(ctx.internalAdapter.updateUser(customer.id, { email }));
  assert.equal(isAdmin(customer), false);

  // Seed berjalan tanpa request, dan admin yang belum terverifikasi tetap bisa masuk.
  await create(email);
  assert.equal((await signIn(email, first)).status, 200);
  const [admin] = await db.select().from(schema.user).where(eq(schema.user.email, email));
  assert.equal(admin.emailVerified, false);
  assert.equal(isAdmin(admin), true);
});

test("reject foreign origins and other content types", async () => {
  const body = { email: "origin@example.org" };
  assert.equal((await post("account/reset-code", body, "", { Origin: "https://untrusted.example.org" })).status, 403);
  assert.equal((await post("account/reset-code", body, "", { "Content-Type": "text/plain" })).status, 415);
});

test("passwords, codes and addresses stay out of the logs", () => {
  const output = logged.join("\n");
  const secrets = [first, second, third, ...mails.flatMap(mail => mail.text.match(/^\d+$/m) ?? [])];
  for (const secret of secrets) assert.equal(output.includes(secret), false);
  assert.equal(output.includes("fail-"), false);
});
