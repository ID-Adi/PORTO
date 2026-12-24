import { APIError } from "better-auth/api";
import { and, eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { trustedOrigins, type createAuth } from "../auth/create-auth.js";
import { user } from "../db/schema/auth.js";
import { accountMail } from "../lib/account-mail.js";
import { sendMail } from "../lib/mailer.js";
import { SlidingWindowRateLimiter } from "../lib/sliding-window-rate-limit.js";
import { createCodes } from "../shop/auth-codes.js";
import type { ShopDb } from "../shop/database.js";

const email = z.string().trim().toLowerCase().max(254).email();
const newPassword = z.string().min(8).max(128);
const resetStart = z.strictObject({ email });
const reset = z.strictObject({ email, code: z.string().regex(/^\d{8}$/), newPassword });
const change = z.strictObject({ currentPassword: z.string().min(1).max(128), newPassword });
const verify = z.strictObject({ code: z.string().regex(/^\d{6}$/) });

const invalidPassword = "Password baru harus 8–128 karakter.";
const invalidCode = "Kode salah atau kedaluwarsa. Periksa kode atau minta kode baru.";
const limited = "Terlalu banyak permintaan. Coba lagi dalam beberapa menit.";
const signedOut = "Sesi berakhir. Silakan masuk kembali.";

/** Akun pawa.my.id: ganti password, reset password lewat email, dan verifikasi email. */
export function createAccountRoutes(db: ShopDb, auth: ReturnType<typeof createAuth>, deliver = sendMail) {
  const app = new Hono();
  const codes = auth.$context.then(ctx => createCodes(db, ctx.secret, deliver));
  const totalMail = new SlidingWindowRateLimiter({ windowMs: 60_000, maxHits: 60 });
  const tooSoon = new SlidingWindowRateLimiter({ windowMs: 60_000, maxHits: 1 });
  const sends = new SlidingWindowRateLimiter({ windowMs: 300_000, maxHits: 3 });
  const attempts = new SlidingWindowRateLimiter({ windowMs: 300_000, maxHits: 10 });
  const canSend = (key: string) => tooSoon.hit(key) && sends.hit(key) && totalMail.hit("smtp");
  const getSession = (c: Context) => auth.api.getSession({ headers: c.req.raw.headers });

  // Hanya nama proses yang dicatat. Objek galat bisa memuat alamat email atau isi pesan.
  function background(label: string, job: Promise<unknown>) {
    job.catch(() => console.error("[account] " + label + " failed"));
  }
  function notifyChanged(to: string) {
    background("password notice", deliver({ to, ...accountMail("Password akun pawa.my.id diubah",
      "Password akunmu baru saja diubah dan semua sesi lama sudah dikeluarkan.") }));
  }
  async function sendReset(address: string) {
    const [found] = await db.select({ id: user.id }).from(user).where(eq(user.email, address)).limit(1);
    if (found && await (await codes).issue({ kind: "reset", email: address }) === "failed") throw Error("MAIL_FAILED");
  }

  app.use("*", bodyLimit({ maxSize: 4096 }));
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (!trustedOrigins.includes(c.req.header("Origin") ?? "")) {
      return c.json({ error: "Asal permintaan tidak diizinkan." }, 403);
    }
    if (c.req.header("Content-Type")?.split(";")[0] !== "application/json") {
      return c.json({ error: "Gunakan JSON." }, 415);
    }
    await next();
  });
  app.onError((err, c) => {
    if (err instanceof SyntaxError) return c.json({ error: "Data tidak valid." }, 400);
    console.error("[account] request failed: " + c.req.path);
    return c.json({ error: "Layanan akun belum tersedia. Coba lagi nanti." }, 503);
  });

  app.post("/change-password", async c => {
    const session = await getSession(c);
    if (!session) return c.json({ error: signedOut }, 401);
    const data = change.safeParse(await c.req.json());
    if (!data.success) return c.json({ error: "Isi password saat ini. " + invalidPassword }, 400);
    if (data.data.currentPassword === data.data.newPassword) {
      return c.json({ error: "Gunakan password baru yang berbeda." }, 400);
    }
    if (!attempts.hit("change:" + session.user.id)) return c.json({ error: limited }, 429);
    try {
      const result = await auth.api.changePassword({
        headers: c.req.raw.headers, body: { ...data.data, revokeOtherSessions: true }, returnHeaders: true,
      });
      for (const cookie of result.headers.getSetCookie()) c.header("Set-Cookie", cookie, { append: true });
    } catch (err) {
      if (!(err instanceof APIError) || err.body?.code !== "INVALID_PASSWORD") throw err;
      return c.json({ error: "Password saat ini salah." }, 400);
    }
    notifyChanged(session.user.email);
    return c.json({ ok: true });
  });

  // Jawaban dan waktunya sama untuk email terdaftar maupun tidak: pencarian akun
  // dan pengiriman berjalan setelah respons, dan batas laju berlaku untuk keduanya.
  app.post("/reset-code", async c => {
    const data = resetStart.safeParse(await c.req.json());
    if (!data.success) return c.json({ error: "Periksa alamat email." }, 400);
    if (!canSend("reset:" + data.data.email)) return c.json({ error: limited }, 429);
    background("reset mail", sendReset(data.data.email));
    return c.json({ ok: true });
  });

  app.post("/reset-password", async c => {
    const data = reset.safeParse(await c.req.json());
    if (!data.success) {
      const password = data.error.issues.some(issue => issue.path[0] === "newPassword");
      return c.json({ error: password ? invalidPassword : invalidCode }, 400);
    }
    const { email, code, newPassword } = data.data;
    if (!await (await codes).consume({ kind: "reset", email }, code)) return c.json({ error: invalidCode }, 400);
    const ctx = await auth.$context;
    const found = await ctx.internalAdapter.findUserByEmail(email, { includeAccounts: true });
    if (!found) return c.json({ error: invalidCode }, 400);
    const password = await ctx.password.hash(newPassword);
    if (found.accounts.some(account => account.providerId === "credential")) {
      await ctx.internalAdapter.updatePassword(found.user.id, password);
    } else {
      await ctx.internalAdapter.createAccount({
        userId: found.user.id, accountId: found.user.id, providerId: "credential", password,
      });
    }
    await ctx.internalAdapter.deleteSessions(found.user.id);
    notifyChanged(email);
    return c.json({ ok: true });
  });

  app.post("/verify-code", async c => {
    const session = await getSession(c);
    if (!session) return c.json({ error: signedOut }, 401);
    if (session.user.emailVerified) return c.json({ ok: true, verified: true });
    if (!canSend("verify:" + session.user.id)) return c.json({ error: limited }, 429);
    const result = await (await codes).issue({ kind: "verify", email: session.user.email, userId: session.user.id });
    if (result === "failed") return c.json({ error: "Email gagal dikirim. Coba lagi setelah satu menit." }, 503);
    if (result === "limited") return c.json({ error: limited }, 429);
    return c.json({ ok: true, verified: false });
  });

  app.post("/verify-email", async c => {
    const session = await getSession(c);
    if (!session) return c.json({ error: signedOut }, 401);
    const data = verify.safeParse(await c.req.json());
    if (!data.success) return c.json({ error: invalidCode }, 400);
    const { id, email } = session.user;
    if (!await (await codes).consume({ kind: "verify", email, userId: id }, data.data.code)) {
      return c.json({ error: invalidCode }, 400);
    }
    await db.update(user).set({ emailVerified: true, updatedAt: new Date() }).where(and(eq(user.id, id), eq(user.email, email)));
    return c.json({ ok: true, verified: true });
  });

  return app;
}
