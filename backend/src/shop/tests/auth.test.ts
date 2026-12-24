import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { Hono } from "hono";
import { createAuth } from "../../auth/create-auth.js";
import * as schema from "../../db/schema/index.js";
import { createShopAuthRoutes } from "../auth-routes.js";

process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("hex");
process.env.BETTER_AUTH_URL = "http://localhost:4002";
process.env.ADMIN_EMAIL = "admin@example.org";
const pg = new PGlite();
const db = drizzle(pg, { schema });
const auth = createAuth(db);
const mail = new Map<string, string>();
const app = new Hono();
app.route("/api/shop/auth", createShopAuthRoutes(db, auth, async ({ to, text }) => {
  if (to === "fail@example.org") throw Error("SMTP unavailable");
  mail.set(to, text.match(/^\d{6}$/m)![0]);
}));
before(() => migrate(db, { migrationsFolder: "src/db/migrations" }));
after(() => pg.close());

const headers = { Origin: "http://localhost:3001", "Content-Type": "application/json" };
const url = "http://localhost:4002/api/shop/auth/";
const post = (path: string, body: object, cookie = "") => app.request(url + path, {
  method: "POST", body: JSON.stringify(body), headers: { ...headers, cookie },
});
const session = async (cookie: string) => (await app.request(url + "session", { headers: { ...headers, cookie } })).json();
function cookies(response: Response) {
  assert.match(response.headers.get("set-cookie") ?? "", /HttpOnly/i);
  return response.headers.getSetCookie().map(s => s.split(";")[0]).join("; ");
}
const password = "first/pass123";
const newPassword = "replacement+456";
const wrong = "000000";

test("verified registration, session restoration, password rotation and sign-out", async () => {
  const email = "shopper@example.org";
  const profile = { user: { email } };
  assert.equal((await post("register-code", { email: " SHOPPER@Example.org " })).status, 200);
  const code = mail.get(email)!;
  assert.match(code, /^\d{6}$/);
  assert.equal((await post("register-code", { email })).status, 429);
  assert.equal((await post("register", { email, password, code: wrong })).status, 400);
  assert.equal((await db.select().from(schema.user)).length, 0);
  const signup = await post("register", { email, password, code });
  assert.equal(signup.status, 201);
  assert.deepEqual(await signup.json(), profile);
  const cookie = cookies(signup);
  assert.deepEqual(await session(cookie), profile);
  const [account] = await db.select().from(schema.user);
  assert.equal(account.emailVerified, true);
  assert.equal(account.role, "user");
  assert.equal((await post("register", { email, password, code })).status, 400);
  const second = cookies(await post("login", { email, password }));
  assert.equal((await post("change-code", { currentPassword: password })).status, 401);
  assert.equal((await post("change-code", { currentPassword: newPassword }, cookie)).status, 400);
  assert.equal((await post("change-code", { currentPassword: password }, cookie)).status, 200);
  const change = { currentPassword: password, newPassword, code: mail.get(email) };
  assert.equal((await post("change-password", change, second)).status, 400);
  assert.equal((await post("change-password", { ...change, code: wrong }, cookie)).status, 400);
  const changed = await post("change-password", change, cookie);
  assert.equal(changed.status, 200);
  assert.deepEqual(await changed.json(), profile);
  const fresh = cookies(changed);
  assert.deepEqual(await session(fresh), profile);
  assert.deepEqual(await session(cookie), { user: null });
  assert.deepEqual(await session(second), { user: null });
  assert.equal((await post("login", { email, password })).status, 401);
  assert.equal((await post("login", { email, password: newPassword })).status, 200);
  assert.equal((await post("logout", {}, fresh)).status, 200);
  assert.deepEqual(await session(fresh), { user: null });
});

test("limit guesses, expire codes and handle mail failure without creating accounts", async () => {
  const email = "attempts@example.org";
  await post("register-code", { email });
  for (let n = 0; n < 5; n++) {
    assert.equal((await post("register", { email, password, code: wrong })).status, 400);
  }
  assert.equal((await post("register", { email, password, code: mail.get(email) })).status, 400);
  const expired = "expired@example.org";
  await post("register-code", { email: expired });
  await db.update(schema.verification).set({ expiresAt: new Date(0) });
  assert.equal((await post("register", { email: expired, password, code: mail.get(expired) })).status, 400);
  assert.equal((await post("register-code", { email: "fail@example.org" })).status, 503);
  assert.equal((await db.select().from(schema.verification)).length, 0);
});

test("block untrusted origins, admin registration and unverified HTTP alternatives", async () => {
  const email = "admin@example.org";
  assert.equal((await post("register-code", { email })).status, 200);
  assert.equal(mail.has(email), false);
  assert.equal((await post("register-code", { email, role: "admin" })).status, 400);
  const blocked = await app.request(url + "register-code", {
    method: "POST", headers: { ...headers, Origin: "https://untrusted.example.org" }, body: JSON.stringify({ email }),
  });
  assert.equal(blocked.status, 403);
  for (const path of ["sign-up/email", "change-password", "set-password"]) {
    const res = await auth.handler(new Request("http://localhost:4002/api/auth/" + path, {
      method: "POST", headers, body: JSON.stringify({ name: "Demo", email, password }),
    }));
    assert.equal(res.status, 404);
  }
});
