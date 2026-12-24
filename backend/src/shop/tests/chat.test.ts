import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema/index.js";
import { billingRoutes } from "../billing/routes.js";
import { ChatFeed, hashToken, linkGuest, sendAsBuyer } from "../chat.js";
import { saveStaff, type Actor } from "../permissions.js";
import { testDatabase } from "./database.js";

const { db, migrate, close } = await testDatabase();
const { chats, chatMessages, orders } = schema;
const person = (id: string, role = "user") => ({ id, email: id + "@example.org", name: id, role });
const people: Record<string, Actor & { name: string }> = Object.fromEntries([person("ani"), person("budi"), person("clerk"), person("admin", "admin")].map(p => [p.id, p]));
process.env.NODE_ENV = "test";
process.env.SHOP_DEMO = "true";
process.env.SHOP_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.SHOP_MOCK_WEBHOOK_SECRET = randomBytes(32).toString("hex");
const identify = async (headers: Headers) => people[headers.get("x-actor") ?? ""] ?? null;
let app = billingRoutes(db, identify);
before(async () => {
  await migrate("src/db/migrations");
  await db.insert(schema.user).values(Object.values(people).map(p => ({ ...p, role: p.role ?? "user" })));
});
after(close);
beforeEach(async () => {
  // Rute baru berarti pembatas laju yang baru.
  app = billingRoutes(db, identify);
  await db.execute(sql`truncate shop_chats, shop_orders, shop_staff cascade`);
});

type Thread = { account: string | null; started: boolean; status: string; unread: number; more: boolean; messages: { id: number; author: string; body: string; clientId: string | null }[] };
/** Browser dengan cookie sendiri. who adalah akun yang sedang masuk. */
class Browser {
  cookie = "";
  constructor(public who = "", public ip: string = randomUUID()) {}
  async call(path: string, body?: object, headers: Record<string, string> = {}) {
    const response = await app.request(path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
      headers: { "x-actor": this.who, cookie: this.cookie, "cf-connecting-ip": this.ip, Origin: "http://localhost:3001", "Content-Type": "application/json", ...headers } });
    for (const line of response.headers.getSetCookie()) this.cookie = /Max-Age=0/i.test(line) ? "" : line.split(";")[0];
    return response;
  }
  get account() { return people[this.who]?.email ?? null; }
  send(text: string, clientId: string = randomUUID(), account = this.account) { return this.call("/shop/chat/messages", { clientId, text, account }); }
  async start(text: string) {
    assert.equal((await this.call("/shop/chat/start", {})).status, 200);
    assert.equal((await this.send(text)).status, 200);
  }
  async read(query = ""): Promise<Thread> {
    const response = await this.call("/shop/chat" + query);
    assert.equal(response.status, 200);
    return response.json();
  }
  async bodies() { return (await this.read()).messages.map(m => m.body); }
}
const staff = async (path: string, body?: object, who = "admin") => app.request("/admin/shop/chats" + path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
  headers: { "x-actor": who, Origin: "http://localhost:3001", "Content-Type": "application/json" } });
const list = async (query = "") => (await (await staff(query)).json()).rows as { id: number; email: string | null; unread: number; status: string; last: { text: string; author: string } }[];
const reply = (id: number, text: string, clientId: string = randomUUID()) => staff(`/${id}/messages`, { clientId, text });

test("a guest chats with an unguessable token that is only stored as a hash", async () => {
  const guest = new Browser();
  assert.deepEqual(await guest.read(), { account: null, started: false, status: "OPEN", unread: 0, messages: [], more: false });
  assert.equal(guest.cookie, "", "membaca saja tidak memberi cookie");
  assert.equal((await guest.send("halo")).status, 409);
  const started = await guest.call("/shop/chat/start", {});
  assert.match(started.headers.get("set-cookie")!, /HttpOnly/i);
  assert.match(started.headers.get("set-cookie")!, /SameSite=Lax/i);
  const token = guest.cookie.split("=")[1];
  assert.match(token, /^[\w-]{43}$/);
  await guest.call("/shop/chat/start", {});
  assert.equal(guest.cookie.split("=")[1], token, "token yang masih berlaku tidak diganti");
  await guest.start("Halo admin");
  const [row] = await db.select().from(chats);
  assert.equal(row.guestHash, hashToken(token));
  assert.ok(!JSON.stringify(await db.select().from(chats)).includes(token));

  // Tamu lain, token karangan dan user lain tidak melihat apa pun.
  const other = new Browser(), forged = new Browser(), member = new Browser("ani");
  await other.start("Percakapan lain");
  forged.cookie = "pawa-chat=" + randomBytes(32).toString("base64url");
  assert.deepEqual(await other.bodies(), ["Percakapan lain"]);
  for (const browser of [forged, member]) assert.deepEqual(await browser.bodies(), []);
  forged.cookie = "pawa-chat=" + row.guestHash;
  assert.deepEqual(await forged.bodies(), [], "hash dari database bukan token");
  await forged.send("tulis");
  assert.deepEqual(await guest.bodies(), ["Halo admin"]);

  process.env.NODE_ENV = "production";
  try {
    const live = await new Browser().call("/shop/chat/start", {}, { Origin: "https://shop.pawa.my.id" });
    assert.match(live.headers.get("set-cookie")!, /^__Host-pawa-chat=.*Path=\/.*Secure/i);
  } finally { process.env.NODE_ENV = "test"; }
});

test("signing in moves the guest chat to the session account, and replies follow it", async () => {
  const browser = new Browser();
  await browser.start("Dari tamu");
  const [{ id }] = await list(), token = browser.cookie;
  assert.equal((await reply(id, "Balasan pertama")).status, 200);
  browser.who = "ani";
  const linked = await browser.read();
  assert.equal(linked.account, "ani@example.org");
  assert.deepEqual(linked.messages.map(m => m.body), ["Dari tamu", "Balasan pertama"]);
  assert.equal(browser.cookie, "", "token tamu dihapus dari browser");
  assert.equal((await list())[0].email, "ani@example.org");

  // Percakapan ikut akun, termasuk di perangkat lain.
  await reply(id, "Balasan kedua");
  assert.deepEqual(await new Browser("ani").bodies(), ["Dari tamu", "Balasan pertama", "Balasan kedua"]);

  // Token bekas tidak membuka, menulis atau memindahkan percakapan akun.
  const thief = new Browser();
  thief.cookie = token;
  assert.deepEqual(await thief.bodies(), []);
  assert.equal((await thief.send("menyusup")).status, 409);
  assert.equal((await thief.call("/shop/chat/stream")).status, 409);
  thief.who = "budi";
  assert.deepEqual(await thief.bodies(), []);
  assert.equal((await list())[0].email, "ani@example.org");
  assert.equal((await db.select().from(chats)).length, 1);
});

test("sign-out and switching accounts in one browser never mix conversations", async () => {
  const browser = new Browser("ani");
  assert.equal((await browser.send("Rahasia Ani")).status, 200);
  browser.who = "";
  assert.deepEqual(await browser.bodies(), []);
  // Tab lama masih mengira Ani yang masuk.
  assert.equal((await browser.send("salah kirim", randomUUID(), "ani@example.org")).status, 409);
  await browser.start("Tamu setelah keluar");
  assert.deepEqual(await browser.bodies(), ["Tamu setelah keluar"]);
  browser.who = "budi";
  const stale = await browser.send("salah akun", randomUUID(), "ani@example.org");
  assert.deepEqual([stale.status, await stale.json()], [409, { error: "ACCOUNT_CHANGED" }]);
  assert.equal((await browser.call("/shop/chat/read", { upTo: 1, account: "ani@example.org" })).status, 409);
  assert.deepEqual(await browser.bodies(), ["Tamu setelah keluar"]);
  browser.who = "ani";
  assert.deepEqual(await browser.bodies(), ["Rahasia Ani"]);
});

test("a guest chat merges into the account's existing chat without losing or repeating messages", async () => {
  const phone = new Browser("ani"), laptop = new Browser(), shared = randomUUID();
  await phone.send("1 dari HP", shared);
  await laptop.call("/shop/chat/start", {});
  await laptop.send("2 dari tamu", shared);
  await phone.send("3 dari HP");
  const guestChat = (await list()).find(r => !r.email)!, accountChat = (await list()).find(r => r.email)!;
  assert.equal((await staff(`/${accountChat.id}/status`, { status: "RESOLVED" })).status, 200);
  await staff(`/${accountChat.id}/read`, { upTo: 2147483647 });
  laptop.who = "ani";
  const all = ["1 dari HP", "2 dari tamu", "3 dari HP"];
  assert.deepEqual(await laptop.bodies(), all);
  assert.deepEqual(await phone.bodies(), all);
  const rows = await list();
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].id, rows[0].status, rows[0].unread], [accountChat.id, "OPEN", 1]);

  // Admin yang masih membuka percakapan tamu diarahkan ke akun yang sama.
  assert.equal((await (await staff("/" + guestChat.id)).json()).id, accountChat.id);
  await reply(guestChat.id, "4 balasan");
  assert.deepEqual(await phone.bodies(), [...all, "4 balasan"]);
});

test("linking races settle on one owner and one chat per account", async () => {
  const token = randomBytes(32).toString("base64url"), hash = hashToken(token);
  await sendAsBuyer(db, { kind: "guest", hash }, { clientId: randomUUID(), text: "satu" });
  const results = await Promise.all([linkGuest(db, "ani", hash), linkGuest(db, "budi", hash), linkGuest(db, "ani", hash)]);
  assert.equal(results.filter(r => r === "linked").length, 1);
  assert.equal((await db.select().from(chats)).length, 1);
  await assert.rejects(sendAsBuyer(db, { kind: "guest", hash }, { clientId: randomUUID(), text: "dua" }), /CHAT_START/);
  assert.equal(await linkGuest(db, "budi", hashToken("belum ada")), "none");
  await db.execute(sql`truncate shop_chats cascade`);
  await Promise.all(Array.from({ length: 6 }, (_, i) => sendAsBuyer(db, { kind: "user", id: "budi" }, { clientId: randomUUID(), text: "pesan " + i })));
  assert.equal((await db.select().from(chats)).length, 1);
  assert.equal((await db.select().from(chatMessages)).length, 6);
});

test("a repeated delivery is stored once on both sides", async () => {
  const guest = new Browser(), clientId = randomUUID();
  await guest.call("/shop/chat/start", {});
  await Promise.all([guest.send("sekali", clientId), guest.send("sekali", clientId)]);
  await guest.send("sekali", clientId);
  assert.deepEqual(await guest.bodies(), ["sekali"]);
  const [{ id }] = await list();
  for (let i = 0; i < 2; i++) assert.equal((await reply(id, "balas", clientId)).status, 200);
  const thread = await guest.read();
  assert.deepEqual(thread.messages.map(m => [m.author, m.body, m.clientId]), [["BUYER", "sekali", clientId], ["STAFF", "balas", null]]);
  assert.equal(JSON.stringify(thread).includes("admin"), false, "identitas staf tidak dikirim ke pembeli");
  assert.equal((await reply(id, " ")).status, 400);
  assert.equal((await reply(999999, "x")).status, 404);
  const page = await guest.read("?limit=1");
  assert.deepEqual([page.more, page.messages.length, page.messages[0].body], [true, 1, "balas"]);
});

test("size, shape, origin and rate limits hold", async () => {
  const guest = new Browser();
  await guest.call("/shop/chat/start", {});
  for (const text of ["", " \n ", "\u0000", "x".repeat(2001)]) assert.equal((await guest.send(text)).status, 400);
  assert.equal((await guest.send("x".repeat(40000))).status, 413);
  assert.equal((await guest.send("ok", "bukan-uuid")).status, 400);
  assert.equal((await guest.call("/shop/chat/messages", { clientId: randomUUID(), text: "x", account: null, userId: "ani" })).status, 400);
  assert.equal((await guest.call("/shop/chat/start", {}, { Origin: "https://evil.example.org" })).status, 403);
  assert.equal((await guest.call("/shop/chat", undefined, { Origin: "https://evil.example.org" })).status, 403);
  assert.equal((await guest.call("/shop/chat/start", {}, { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await guest.send("<b>a</b>\r\n\u0007b")).status, 200);
  assert.deepEqual(await guest.bodies(), ["<b>a</b>\nb"]);
  const codes = [];
  for (let i = 0; i < 13; i++) codes.push((await guest.send("pesan " + i)).status);
  assert.equal(codes.at(-1), 429);
  // Satu alamat tidak bisa membuat percakapan tanpa batas.
  const made = [];
  for (let i = 0; i < 31; i++) { const fresh = new Browser("", "satu-alamat"); await fresh.call("/shop/chat/start", {}); made.push((await fresh.send("x")).status); }
  assert.deepEqual([made[29], made[30]], [200, 429]);
});

test("staff list, search, filter, unread count and order links follow permissions", async () => {
  const guest = new Browser(), ani = new Browser("ani");
  await guest.start("Tanya 100% garansi");
  await ani.send("Pesanan saya mana");
  await ani.send("Halo?");
  const [order] = await db.insert(orders).values({ customerId: "ani", customerEmail: "ani@example.org", invoiceNumber: "PW-CHAT-1", checkoutKey: "chat", expiredAt: new Date(),
    subtotal: "1", grandTotal: "1", status: "COMPLETED" }).returning();
  const rows = await list();
  assert.deepEqual(rows.map(r => [r.email, r.unread, r.last.text]), [["ani@example.org", 2, "Halo?"], [null, 1, "Tanya 100% garansi"]]);
  const [mine, visitor] = rows;
  assert.deepEqual(await (await staff("/unread")).json(), { count: 2 });
  for (const [q, id] of [["ANI@", mine.id], ["PW-CHAT", mine.id], ["100%", visitor.id], ["#" + visitor.id, visitor.id]] as const) {
    assert.deepEqual((await list("?q=" + encodeURIComponent(q))).map(r => r.id), [id], q);
  }
  const busy = await Promise.all(Array.from({ length: 320 }, () => staff("/unread")));
  assert.ok(busy.every(r => r.status === 200), "chat ramai tidak memakai jatah laporan");
  assert.equal((await app.request("/admin/shop/me", { headers: { "x-actor": "admin" } })).status, 200);
  const thread = await (await staff("/" + mine.id)).json();
  assert.deepEqual(thread.orders.map((o: { id: number }) => o.id), [order.id]);
  assert.deepEqual((await (await staff("/" + visitor.id)).json()).orders, []);
  // Hanya pesan yang sudah terlihat yang ditandai dibaca.
  await staff(`/${mine.id}/read`, { upTo: thread.messages[0].id });
  assert.equal((await list())[0].unread, 1);
  await staff(`/${mine.id}/read`, { upTo: thread.messages[1].id });
  assert.deepEqual(await (await staff("/unread")).json(), { count: 1 });
  await staff(`/${mine.id}/status`, { status: "RESOLVED" });
  assert.deepEqual((await list("?status=OPEN")).map(r => r.id), [visitor.id]);
  assert.deepEqual((await list("?status=RESOLVED")).map(r => r.id), [mine.id]);
  await ani.send("Masih belum");
  assert.equal((await list("?status=OPEN")).length, 2, "pesan baru membuka lagi percakapan");

  await reply(mine.id, "Sedang dicek");
  const seen = await ani.read();
  assert.equal(seen.unread, 1);
  await guest.call("/shop/chat/read", { upTo: seen.messages.at(-1)!.id, account: null });
  assert.equal((await ani.read()).unread, 1, "tamu tidak bisa menandai percakapan orang lain");
  await ani.call("/shop/chat/read", { upTo: seen.messages.at(-1)!.id, account: ani.account });
  assert.equal((await ani.read()).unread, 0);

  for (const path of ["", "/unread", "/stream", "/" + mine.id]) assert.equal((await staff(path, undefined, "ani")).status, 403);
  assert.equal((await staff("", undefined, "")).status, 401);
  await saveStaff(db, people.admin, { email: "clerk@example.org", permissions: ["shop.order.review"] });
  assert.equal((await staff(`/${mine.id}/messages`, { clientId: randomUUID(), text: "x" }, "clerk")).status, 403);
  await saveStaff(db, people.admin, { email: "clerk@example.org", permissions: ["shop.chat.manage"] });
  assert.deepEqual((await (await staff("/" + mine.id, undefined, "clerk")).json()).orders, [], "pesanan butuh izin pesanan");
});

test("streams wake only the right person and carry no content", async () => {
  const ani = new Browser("ani"), guest = new Browser();
  await ani.send("Halo");
  await guest.start("Tamu");
  const open = async (response: Response) => {
    assert.equal(response.status, 200);
    const reader = response.body!.getReader(), decode = new TextDecoder();
    const next = async (ms = 1000) => Promise.race([reader.read().then(r => decode.decode(r.value)), new Promise<string>(r => setTimeout(() => r(""), ms))]);
    return { next, stop: () => reader.cancel() };
  };
  const mine = await open(await ani.call("/shop/chat/stream")), theirs = await open(await guest.call("/shop/chat/stream")), panel = await open(await staff("/stream"));
  for (const stream of [mine, theirs, panel]) assert.match(await stream.next(), /event: ready/);
  await reply((await list("?q=ani@"))[0].id, "Isi rahasia");
  const event = await mine.next();
  assert.match(event, /event: change/);
  assert.ok(!event.includes("rahasia"));
  assert.match(await panel.next(), /event: change/);
  assert.equal(await theirs.next(150), "");
  await Promise.all([mine.stop(), theirs.stop(), panel.stop()]);

  const feed = new ChatFeed();
  const stops = Array.from({ length: 20 }, () => feed.subscribe("user:x", () => {}));
  assert.equal(feed.subscribe("user:x", () => {}), null);
  stops.forEach(stop => { stop!(); stop!(); });
  assert.equal(feed.size, 0);
});

test("a failure log never contains the message", async () => {
  const lines: string[] = [], original = console.error;
  console.error = (...parts) => { lines.push(parts.map(String).join(" ")); };
  try {
    app = billingRoutes(new Proxy(db, { get: (target, key) => key === "transaction" ? () => { throw Error("Failed query: insert params: ISI-PRIBADI"); } : Reflect.get(target, key) }), identify);
    assert.equal((await new Browser("ani").send("ISI-PRIBADI")).status, 503);
  } finally { console.error = original; }
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes("ISI-PRIBADI"));
  assert.equal((await db.select().from(chats).where(eq(chats.userId, "ani"))).length, 0);
});
