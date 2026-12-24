import type { Context, Hono, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { shopOrigins } from "../auth/create-auth.js";
import { SlidingWindowRateLimiter } from "../lib/sliding-window-rate-limit.js";
import * as chat from "./chat.js";
import type { ShopDb } from "./database.js";
import type { Actor } from "./permissions.js";

type App = Hono<{ Variables: { actor: Actor } }>;
type Visitor = { actor: Actor | null; owner: chat.Owner | null };

const production = () => process.env.NODE_ENV === "production";
// Awalan __Host- mencegah subdomain lain menanam token pilihannya.
const cookieName = () => production() ? "__Host-pawa-chat" : "pawa-chat";
const cookieOptions = () => ({ path: "/", httpOnly: true, sameSite: "Lax" as const, secure: production() });
const chatId = (c: Context) => z.coerce.number().int().positive().max(2147483647).parse(c.req.param("id"));

function changes(c: Context, feed: chat.ChatFeed, key: string) {
  let changed = false, wake = () => {};
  const stop = feed.subscribe(key, () => { changed = true; wake(); });
  if (!stop) return c.json({ error: "LIMIT" }, 503);
  c.header("X-Accel-Buffering", "no");
  return streamSSE(c, async stream => {
    stream.onAbort(() => { stop(); wake(); });
    try {
      // Langganan sudah aktif sebelum "ready", jadi pembacaan ulang sesudahnya tidak melewatkan pesan.
      await stream.writeSSE({ event: "ready", data: "" });
      while (!stream.aborted) {
        // Cloudflare memutus koneksi yang diam 100 detik.
        if (!changed) await new Promise<void>(resolve => { const timer = setTimeout(resolve, 25_000); wake = () => { clearTimeout(timer); resolve(); }; });
        if (stream.aborted) break;
        const event = changed ? "change" : "ping";
        changed = false;
        await stream.writeSSE({ event, data: "" });
      }
    } finally { stop(); }
  });
}

/** Harus dipasang sebelum middleware sesi toko, karena tamu juga boleh memakai chat. */
export function buyerChatRoutes(app: App, db: ShopDb, identify: (headers: Headers) => Promise<Actor | null>, feed: chat.ChatFeed) {
  const minute = 60_000;
  // Satu alamat bisa dipakai banyak pelanggan operator seluler, jadi batas per alamat lebih longgar.
  const visits = new SlidingWindowRateLimiter({ windowMs: minute, maxHits: 600 });
  const perOwner = new SlidingWindowRateLimiter({ windowMs: minute, maxHits: 12 });
  const perAddress = new SlidingWindowRateLimiter({ windowMs: minute, maxHits: 60 });
  const newChats = new SlidingWindowRateLimiter({ windowMs: 60 * minute, maxHits: 30 });
  const address = (c: Context) => c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0].trim() ?? "direct";

  const guard: MiddlewareHandler = async (c, next) => {
    c.header("Cache-Control", "no-store");
    const origin = c.req.header("Origin");
    if ((origin || c.req.method !== "GET") && !shopOrigins.includes(origin ?? "")) return c.json({ error: "FORBIDDEN" }, 403);
    if (c.req.method !== "GET" && c.req.header("Content-Type")?.split(";")[0] !== "application/json") return c.json({ error: "JSON_REQUIRED" }, 415);
    if (!visits.hit(address(c))) return c.json({ error: "LIMIT" }, 429);
    await next();
  };
  // Teks 4000 karakter bisa menjadi 6 byte per karakter setelah JSON.
  const small = bodyLimit({ maxSize: 32768, onError: c => c.json({ error: "INVALID_INPUT" }, 413) });

  /** Sesi server selalu menang atas token tamu. Token yang masih punya percakapan ditautkan saat itu juga. */
  async function visitor(c: Context): Promise<Visitor> {
    const actor = await identify(c.req.raw.headers), token = getCookie(c, cookieName());
    const hash = chat.validToken(token) ? chat.hashToken(token) : null;
    if (!actor) return { actor, owner: hash ? { kind: "guest", hash } : null };
    if (hash) {
      const result = await chat.linkGuest(db, actor.id, hash);
      // Token tanpa percakapan dibiarkan. Pesan pertamanya mungkin masih dalam perjalanan.
      if (result !== "none") deleteCookie(c, cookieName(), cookieOptions());
      if (result === "linked") feed.publish("guest:" + hash, "user:" + actor.id);
    }
    return { actor, owner: { kind: "user", id: actor.id } };
  }
  const changedAccount = (c: Context, who: Visitor, account: string | null) =>
    (who.actor?.email ?? null) === account ? null : c.json({ error: "ACCOUNT_CHANGED" }, 409);

  app.get("/shop/chat", guard, async c => {
    const { limit } = chat.threadDto.parse(c.req.query()), who = await visitor(c);
    return c.json({ account: who.actor?.email ?? null, ...await chat.buyerThread(db, who.owner, limit) });
  });
  app.get("/shop/chat/stream", guard, async c => {
    const { owner } = await visitor(c);
    // Tamu tanpa percakapan tidak punya apa pun untuk ditunggu.
    if (!owner || (owner.kind === "guest" && !await chat.findChat(db, owner))) return c.json({ error: "CHAT_START" }, 409);
    return changes(c, feed, chat.ownerKey(owner));
  });
  // Token diberikan sebelum pesan pertama. Pesan yang diulang karena jawabannya hilang tetap masuk ke percakapan yang sama.
  app.post("/shop/chat/start", guard, small, async c => {
    z.strictObject({}).parse(await c.req.json());
    const { owner } = await visitor(c);
    if (!owner || (owner.kind === "guest" && await chat.tokenSpent(db, owner.hash))) {
      setCookie(c, cookieName(), chat.newToken(), { ...cookieOptions(), maxAge: 365 * 86400 });
    }
    return c.json({ ok: true });
  });
  app.post("/shop/chat/messages", guard, small, async c => {
    const { account, ...input } = chat.buyerMessageDto.parse(await c.req.json()), who = await visitor(c);
    const refused = changedAccount(c, who, account);
    if (refused) return refused;
    if (!who.owner) return c.json({ error: "CHAT_START" }, 409);
    const key = chat.ownerKey(who.owner);
    if (!perOwner.hit(key) || !perAddress.hit(address(c))) return c.json({ error: "LIMIT" }, 429);
    if (!await chat.findChat(db, who.owner) && !newChats.hit(address(c))) return c.json({ error: "LIMIT" }, 429);
    try {
      const { added } = await chat.sendAsBuyer(db, who.owner, input);
      if (added) feed.publish(key);
    } catch (error) {
      if ((error as Error).message === "CHAT_START") return c.json({ error: "CHAT_START" }, 409);
      throw error;
    }
    return c.json({ ok: true });
  });
  app.post("/shop/chat/read", guard, small, async c => {
    const { account, upTo } = chat.buyerReadDto.parse(await c.req.json()), who = await visitor(c);
    const refused = changedAccount(c, who, account);
    if (refused) return refused;
    if (who.owner && await chat.readAsBuyer(db, who.owner, upTo)) feed.publish(chat.ownerKey(who.owner));
    return c.json({ ok: true });
  });
}

/** Dipasang setelah middleware admin. Sesi, asal dan laju sudah diperiksa di sana. */
export function staffChatRoutes(app: App, db: ShopDb, allowed: MiddlewareHandler<{ Variables: { actor: Actor } }>, feed: chat.ChatFeed) {
  app.get("/admin/shop/chats", allowed, async c => c.json(await chat.listChats(db, chat.listDto.parse(c.req.query()))));
  app.get("/admin/shop/chats/unread", allowed, async c => c.json(await chat.unreadChats(db)));
  app.get("/admin/shop/chats/stream", allowed, c => changes(c, feed, "staff"));
  app.get("/admin/shop/chats/:id", allowed, async c =>
    c.json(await chat.staffThread(db, c.get("actor"), chatId(c), chat.threadDto.parse(c.req.query()).limit)));
  app.post("/admin/shop/chats/:id/messages", allowed, async c => {
    const { key, added } = await chat.sendAsStaff(db, c.get("actor").id, chatId(c), chat.messageDto.parse(await c.req.json()));
    if (added) feed.publish(key);
    return c.json({ ok: true });
  });
  app.post("/admin/shop/chats/:id/read", allowed, async c => {
    if (await chat.readAsStaff(db, chatId(c), chat.readDto.parse(await c.req.json()).upTo)) feed.publish();
    return c.json({ ok: true });
  });
  app.post("/admin/shop/chats/:id/status", allowed, async c => {
    feed.publish(await chat.changeStatus(db, chatId(c), chat.statusDto.parse(await c.req.json()).status));
    return c.json({ ok: true });
  });
}
