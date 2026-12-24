import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { shopOrigins, type createAuth } from "../auth/create-auth.js";
import { user } from "../db/schema/auth.js";
import { sendMail } from "../lib/mailer.js";
import { SlidingWindowRateLimiter } from "../lib/sliding-window-rate-limit.js";
import { createCodes, type CodeTarget } from "./auth-codes.js";
import type { ShopDb } from "./database.js";

const email = z.string().trim().toLowerCase().max(254).email();
const password = z.string().min(8).max(128);
const code = z.string().regex(/^\d{6}$/);
const start = z.strictObject({ email });
const credentials = start.extend({ password });
const registration = credentials.extend({ code });
const current = z.strictObject({ currentPassword: password });
const change = current.extend({ newPassword: password, code });
const invalid = "Periksa email dan kata sandi (8–128 karakter).";
const invalidCode = "Kode salah atau kedaluwarsa. Periksa kode atau minta kode baru.";
const limited = "Terlalu banyak permintaan. Coba lagi dalam beberapa menit.";

function forwardCookies(c: Context, headers: Headers) {
  for (const cookie of headers.getSetCookie()) c.header("Set-Cookie", cookie, { append: true });
}

export function createShopAuthRoutes(db: ShopDb, auth: ReturnType<typeof createAuth>, deliver = sendMail) {
  const app = new Hono();
  const codes = auth.$context.then(ctx => createCodes(db, ctx.secret, deliver));
  const totalMail = new SlidingWindowRateLimiter({ windowMs: 60_000, maxHits: 60 });
  const sends = new SlidingWindowRateLimiter({ windowMs: 300_000, maxHits: 3 });
  const attempts = new SlidingWindowRateLimiter({ windowMs: 300_000, maxHits: 10 });
  const tooSoon = new SlidingWindowRateLimiter({ windowMs: 60_000, maxHits: 1 });
  function canSend(key: string) {
    return tooSoon.hit(key) && sends.hit(key);
  }

  app.use("*", bodyLimit({ maxSize: 4096 }));
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    const origin = c.req.header("Origin");
    if ((origin || c.req.method !== "GET") && !shopOrigins.includes(origin ?? "")) {
      return c.json({ error: "Asal permintaan tidak diizinkan." }, 403);
    }
    if (c.req.method === "POST" && c.req.header("Content-Type")?.split(";")[0] !== "application/json") {
      return c.json({ error: "Gunakan JSON." }, 415);
    }
    await next();
  });
  app.onError((err, c) => {
    if (err instanceof SyntaxError) return c.json({ error: "Data tidak valid." }, 400);
    if (err instanceof APIError && err.statusCode < 500) {
      return c.json({ error: "Data akun tidak sesuai atau sesi berakhir. Coba masuk kembali." }, 400);
    }
    return c.json({ error: "Layanan akun belum tersedia. Coba lagi nanti." }, 503);
  });

  app.get("/session", async c => {
    const result = await auth.api.getSession({ headers: c.req.raw.headers, returnHeaders: true });
    forwardCookies(c, result.headers);
    return c.json({ user: result.response ? { email: result.response.user.email } : null });
  });

  app.post("/login", async c => {
    const data = credentials.safeParse(await c.req.json());
    if (!data.success) return c.json({ error: invalid }, 400);
    if (!attempts.hit("login:" + data.data.email)) return c.json({ error: limited }, 429);
    try {
      const result = await auth.api.signInEmail({
        headers: c.req.raw.headers, body: { ...data.data, rememberMe: true }, returnHeaders: true,
      });
      forwardCookies(c, result.headers);
      return c.json({ user: { email: result.response.user.email } });
    } catch (err) {
      if (!(err instanceof APIError) || err.statusCode >= 500) throw err;
      return c.json({ error: "Email atau kata sandi salah." }, 401);
    }
  });

  app.post("/logout", async c => {
    const result = await auth.api.signOut({ headers: c.req.raw.headers, returnHeaders: true });
    forwardCookies(c, result.headers);
    return c.json({ user: null });
  });

  async function reserved(address: string) {
    if (address === process.env.ADMIN_EMAIL?.trim().toLowerCase()) return true;
    const [found] = await db.select({ id: user.id }).from(user).where(eq(user.email, address)).limit(1);
    return Boolean(found);
  }

  async function issue(c: Context, target: CodeTarget) {
    if (!totalMail.hit("smtp")) return c.json({ error: limited }, 429);
    const result = await (await codes).issue(target);
    if (result === "failed") return c.json({ error: "Email gagal dikirim. Coba lagi setelah satu menit." }, 503);
    if (result === "limited") return c.json({ error: limited }, 429);
    return c.json({ ok: true });
  }

  app.post("/register-code", async c => {
    const data = start.safeParse(await c.req.json());
    if (!data.success) return c.json({ error: "Periksa alamat email." }, 400);
    const { email } = data.data;
    if (!canSend("register:" + email)) return c.json({ error: limited }, 429);
    if (await reserved(email)) return c.json({ ok: true });
    return issue(c, { kind: "register", email });
  });

  app.post("/register", async c => {
    const data = registration.safeParse(await c.req.json());
    if (!data.success) return c.json({ error: invalid }, 400);
    const { email, password, code } = data.data;
    if (!await (await codes).consume({ kind: "register", email }, code) || await reserved(email)) {
      return c.json({ error: invalidCode }, 400);
    }
    const result = await auth.api.signUpEmail({
      headers: c.req.raw.headers, body: { email, password, name: email.split("@")[0], rememberMe: true },
      returnHeaders: true,
    });
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, result.response.user.id));
    forwardCookies(c, result.headers);
    return c.json({ user: { email } }, 201);
  });

  app.post("/change-code", async c => {
    const headers = c.req.raw.headers;
    const session = await auth.api.getSession({ headers });
    if (!session) return c.json({ error: "Masuk kembali untuk mengganti kata sandi." }, 401);
    const data = current.safeParse(await c.req.json());
    if (!data.success) return c.json({ error: invalid }, 400);
    if (!attempts.hit("change:" + session.user.id)) return c.json({ error: limited }, 429);
    try {
      await auth.api.verifyPassword({ headers, body: { password: data.data.currentPassword } });
    } catch (err) {
      if (!(err instanceof APIError) || err.statusCode >= 500) throw err;
      return c.json({ error: "Kata sandi saat ini salah." }, 400);
    }
    if (!canSend("change:" + session.user.id)) return c.json({ error: limited }, 429);
    return issue(c, { kind: "change", email: session.user.email, sessionId: session.session.id });
  });

  app.post("/change-password", async c => {
    const headers = c.req.raw.headers;
    const session = await auth.api.getSession({ headers });
    if (!session) return c.json({ error: "Sesi berakhir. Silakan masuk kembali." }, 401);
    const data = change.safeParse(await c.req.json());
    if (!data.success) return c.json({ error: "Periksa kata sandi dan kode." }, 400);
    const { currentPassword, newPassword, code } = data.data;
    if (currentPassword === newPassword) return c.json({ error: "Gunakan kata sandi baru yang berbeda." }, 400);
    const target = { kind: "change" as const, email: session.user.email, sessionId: session.session.id };
    if (!await (await codes).consume(target, code)) return c.json({ error: invalidCode }, 400);
    const result = await auth.api.changePassword({
      headers, body: { currentPassword, newPassword, revokeOtherSessions: true }, returnHeaders: true,
    });
    forwardCookies(c, result.headers);
    return c.json({ user: { email: session.user.email } });
  });

  return app;
}
