import { createHash, randomBytes } from "node:crypto";
import { and, count, desc, eq, exists, ilike, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { user } from "../db/schema/auth.js";
import { chatMessages, chats, orders } from "../db/schema/shop.js";
import type { ShopDb } from "./database.js";
import { permissionsOf, type Actor } from "./permissions.js";

export type Owner = { kind: "user"; id: string } | { kind: "guest"; hash: string };
type Tx = Parameters<Parameters<ShopDb["transaction"]>[0]>[0];

export const maxLength = 2000;
/** Karakter kontrol dibuang, baris baru dipertahankan. Isi selalu ditampilkan sebagai teks biasa. */
const text = z.string().max(maxLength * 2).transform(s => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim())
  .pipe(z.string().min(1).max(maxLength));
export const messageDto = z.strictObject({ clientId: z.uuid(), text });
/** account hanya memastikan tab memakai sesi yang sama dengan server. Pemilik percakapan selalu dari sesi atau cookie. */
const account = z.string().max(254).nullable();
export const buyerMessageDto = messageDto.extend({ account });
export const readDto = z.strictObject({ upTo: z.int().positive().max(2147483647) });
export const buyerReadDto = readDto.extend({ account });
export const threadDto = z.object({ limit: z.coerce.number().int().min(1).max(1000).default(50) });
export const statusDto = z.strictObject({ status: z.enum(["OPEN", "RESOLVED"]) });
export const listDto = z.object({ q: z.string().trim().max(120).default(""), status: z.enum(["OPEN", "RESOLVED"]).optional(),
  offset: z.coerce.number().int().min(0).max(1000000).default(0) });

export const newToken = () => randomBytes(32).toString("base64url");
export const validToken = (token: string | undefined): token is string => /^[\w-]{43}$/.test(token ?? "");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const ownerKey = (owner: Owner) => owner.kind === "user" ? "user:" + owner.id : "guest:" + owner.hash;
const spent = (chat: { userId: string | null; mergedInto: number | null }) => chat.userId !== null || chat.mergedInto !== null;

/**
 * Pemberitahuan tanpa isi. Browser membaca ulang lewat API, jadi hak akses diperiksa pada setiap pembacaan.
 * Berlaku untuk satu proses API, sama seperti production saat ini.
 */
export class ChatFeed {
  private listeners = new Map<string, Set<() => void>>();
  size = 0;
  /** null berarti batas sambungan tercapai. */
  subscribe(key: string, listener: () => void) {
    const group = this.listeners.get(key) ?? new Set();
    if (this.size >= 2000 || group.size >= 20) return null;
    this.listeners.set(key, group.add(listener));
    this.size++;
    return () => {
      if (!group.delete(listener)) return;
      this.size--;
      if (!group.size && this.listeners.get(key) === group) this.listeners.delete(key);
    };
  }
  publish(...keys: string[]) {
    for (const key of new Set([...keys, "staff"])) for (const listener of this.listeners.get(key) ?? []) listener();
  }
}

const owned = (owner: Owner) => owner.kind === "user" ? eq(chats.userId, owner.id)
  : and(eq(chats.guestHash, owner.hash), isNull(chats.userId), isNull(chats.mergedInto));
export async function findChat(db: ShopDb, owner: Owner) {
  const [chat] = await db.select().from(chats).where(owned(owner));
  return chat ?? null;
}
/** Token yang percakapannya sudah masuk ke akun. Token seperti ini tidak berlaku lagi. */
export async function tokenSpent(db: ShopDb, hash: string) {
  const [chat] = await db.select().from(chats).where(eq(chats.guestHash, hash));
  return !!chat && spent(chat);
}

async function latest(db: ShopDb, chatId: number, limit: number) {
  const rows = await db.select({ id: chatMessages.id, author: chatMessages.author, clientId: chatMessages.clientId, body: chatMessages.body,
    createdAt: chatMessages.createdAt, staff: user.name }).from(chatMessages).leftJoin(user, eq(user.id, chatMessages.staffId))
    .where(eq(chatMessages.chatId, chatId)).orderBy(desc(chatMessages.createdAt), desc(chatMessages.id)).limit(limit + 1);
  return { messages: rows.slice(0, limit).reverse(), more: rows.length > limit };
}
async function unreadOf(db: ShopDb, chatId: number, author: "BUYER" | "STAFF") {
  const [row] = await db.select({ n: count() }).from(chatMessages)
    .where(and(eq(chatMessages.chatId, chatId), eq(chatMessages.author, author), isNull(chatMessages.readAt)));
  return row.n;
}

/** Isi untuk pembeli. Nama staf dan ID percakapan tidak ikut dikirim. */
export async function buyerThread(db: ShopDb, owner: Owner | null, limit: number) {
  const chat = owner && await findChat(db, owner);
  if (!chat) return { started: false, status: "OPEN" as const, unread: 0, messages: [], more: false };
  const { messages, more } = await latest(db, chat.id, limit);
  return { started: true, status: chat.status, unread: await unreadOf(db, chat.id, "STAFF"), more,
    messages: messages.map(({ id, author, clientId, body, createdAt }) => ({ id, author, body, createdAt, clientId: author === "BUYER" ? clientId : null })) };
}

async function openForWriting(tx: Tx, owner: Owner) {
  const match = owner.kind === "user" ? eq(chats.userId, owner.id) : eq(chats.guestHash, owner.hash);
  const read = async () => (await tx.select().from(chats).where(match).for("update"))[0];
  let chat = await read();
  if (!chat) {
    // Kunci baris user membuat pembuatan percakapan dan penautan tamu berjalan bergantian.
    if (owner.kind === "user") await tx.select({ id: user.id }).from(user).where(eq(user.id, owner.id)).for("no key update");
    await tx.insert(chats).values(owner.kind === "user" ? { userId: owner.id } : { guestHash: owner.hash }).onConflictDoNothing();
    chat = await read();
  }
  if (!chat || (owner.kind === "guest" && spent(chat))) throw Error("CHAT_START");
  return chat;
}
async function insertOnce(tx: Tx, chatId: number, author: "BUYER" | "STAFF", input: z.output<typeof messageDto>, staffId?: string) {
  const [added] = await tx.insert(chatMessages).values({ chatId, author, clientId: input.clientId, body: input.text, staffId })
    .onConflictDoNothing().returning({ createdAt: chatMessages.createdAt });
  return added ?? null;
}

export async function sendAsBuyer(db: ShopDb, owner: Owner, input: z.output<typeof messageDto>) {
  return db.transaction(async tx => {
    const chat = await openForWriting(tx, owner);
    const added = await insertOnce(tx, chat.id, "BUYER", input);
    // Pesan baru membuka lagi percakapan yang sudah selesai.
    if (added) await tx.update(chats).set({ status: "OPEN", lastMessageAt: added.createdAt }).where(eq(chats.id, chat.id));
    return { added: !!added };
  });
}
async function markRead(db: ShopDb, chatId: number, author: "BUYER" | "STAFF", upTo: number) {
  const rows = await db.update(chatMessages).set({ readAt: new Date() }).where(and(eq(chatMessages.chatId, chatId), eq(chatMessages.author, author),
    lte(chatMessages.id, upTo), isNull(chatMessages.readAt))).returning({ id: chatMessages.id });
  return rows.length;
}
export async function readAsBuyer(db: ShopDb, owner: Owner, upTo: number) {
  const chat = await findChat(db, owner);
  return chat ? markRead(db, chat.id, "STAFF", upTo) : 0;
}

/**
 * Memindahkan percakapan tamu ke akun dari sesi server. Bila akun sudah punya percakapan, pesannya digabung menurut waktu.
 * Percakapan yang sudah milik akun tidak pernah berpindah lagi. "none" berarti token belum punya percakapan.
 */
export async function linkGuest(db: ShopDb, userId: string, hash: string): Promise<"none" | "spent" | "linked"> {
  const [found] = await db.select().from(chats).where(eq(chats.guestHash, hash));
  if (!found) return "none";
  if (spent(found)) return "spent";
  return db.transaction(async tx => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("no key update");
    const [guest] = await tx.select().from(chats).where(eq(chats.guestHash, hash)).for("update");
    if (!guest || spent(guest)) return "spent";
    const [own] = await tx.select().from(chats).where(eq(chats.userId, userId)).for("update");
    if (!own) {
      await tx.update(chats).set({ userId }).where(eq(chats.id, guest.id));
      return "linked";
    }
    // ID browser yang kebetulan sama diganti supaya pesannya tidak hilang.
    await tx.update(chatMessages).set({ chatId: own.id, clientId: sql`case when exists (select 1 from shop_chat_messages o where o.chat_id = ${own.id}
      and o.author = ${chatMessages.author} and o.client_id = ${chatMessages.clientId}) then gen_random_uuid()::text else ${chatMessages.clientId} end` })
      .where(eq(chatMessages.chatId, guest.id));
    await tx.update(chats).set({ status: guest.status === "OPEN" ? "OPEN" : own.status,
      lastMessageAt: guest.lastMessageAt > own.lastMessageAt ? guest.lastMessageAt : own.lastMessageAt }).where(eq(chats.id, own.id));
    await tx.update(chats).set({ mergedInto: own.id }).where(eq(chats.id, guest.id));
    return "linked";
  });
}

/** Alamat percakapan tamu yang sudah digabung tetap menuju percakapan akunnya. */
async function resolveChat(db: ShopDb | Tx, id: number, lock = false) {
  const read = async (target: number) => {
    const query = db.select().from(chats).where(eq(chats.id, target));
    return (await (lock ? query.for("update") : query))[0];
  };
  let chat = await read(id);
  if (chat?.mergedInto) chat = await read(chat.mergedInto);
  if (!chat) throw Error("NOT_FOUND");
  return chat;
}
const keyOf = (chat: typeof chats.$inferSelect) => chat.userId ? "user:" + chat.userId : "guest:" + chat.guestHash;

export async function listChats(db: ShopDb, input: z.infer<typeof listDto>) {
  const word = "%" + input.q.replace(/[\\%_]/g, "\\$&") + "%", number = /^#?(\d{1,9})$/.exec(input.q)?.[1];
  const rows = await db.select({ id: chats.id, email: user.email, name: user.name, status: chats.status, lastMessageAt: chats.lastMessageAt,
    unread: sql<number>`(select count(*)::int from shop_chat_messages m where m.chat_id = shop_chats.id and m.author = 'BUYER' and m.read_at is null)`,
    last: sql<{ author: "BUYER" | "STAFF"; text: string } | null>`(select json_build_object('author', m.author, 'text', left(m.body, 140))
      from shop_chat_messages m where m.chat_id = shop_chats.id order by m.created_at desc, m.id desc limit 1)`,
  }).from(chats).leftJoin(user, eq(user.id, chats.userId)).where(and(isNull(chats.mergedInto), input.status ? eq(chats.status, input.status) : undefined,
    input.q ? or(ilike(user.email, word), ilike(user.name, word), number ? eq(chats.id, Number(number)) : undefined,
      exists(db.select({ id: orders.id }).from(orders).where(and(eq(orders.customerId, chats.userId), ilike(orders.invoiceNumber, word)))),
      exists(db.select({ id: chatMessages.id }).from(chatMessages).where(and(eq(chatMessages.chatId, chats.id), ilike(chatMessages.body, word))))) : undefined))
    .orderBy(desc(chats.lastMessageAt), desc(chats.id)).limit(26).offset(input.offset);
  return { rows: rows.slice(0, 25), more: rows.length > 25 };
}
export async function unreadChats(db: ShopDb) {
  const [row] = await db.select({ n: sql<number>`count(distinct ${chatMessages.chatId})::int` }).from(chatMessages)
    .where(and(eq(chatMessages.author, "BUYER"), isNull(chatMessages.readAt)));
  return { count: row.n };
}
export async function staffThread(db: ShopDb, actor: Actor, id: number, limit: number) {
  const chat = await resolveChat(db, id);
  const [owner] = chat.userId ? await db.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, chat.userId)) : [];
  // Pesanan hanya untuk staf yang memang boleh membukanya.
  const related = chat.userId && (await permissionsOf(db, actor)).includes("shop.order.review")
    ? await db.select({ id: orders.id, invoice: orders.invoiceNumber, status: orders.status, total: orders.grandTotal }).from(orders)
      .where(eq(orders.customerId, chat.userId)).orderBy(desc(orders.id)).limit(5) : [];
  return { id: chat.id, status: chat.status, createdAt: chat.createdAt, email: owner?.email ?? null, name: owner?.name ?? null, orders: related,
    unread: await unreadOf(db, chat.id, "BUYER"), ...await latest(db, chat.id, limit) };
}
export async function sendAsStaff(db: ShopDb, staffId: string, id: number, input: z.output<typeof messageDto>) {
  return db.transaction(async tx => {
    const chat = await resolveChat(tx, id, true);
    const added = await insertOnce(tx, chat.id, "STAFF", input, staffId);
    if (added) await tx.update(chats).set({ lastMessageAt: added.createdAt }).where(eq(chats.id, chat.id));
    return { key: keyOf(chat), added: !!added };
  });
}
export async function readAsStaff(db: ShopDb, id: number, upTo: number) {
  return markRead(db, (await resolveChat(db, id)).id, "BUYER", upTo);
}
export async function changeStatus(db: ShopDb, id: number, status: "OPEN" | "RESOLVED") {
  const chat = await resolveChat(db, id);
  await db.update(chats).set({ status }).where(eq(chats.id, chat.id));
  return keyOf(chat);
}
