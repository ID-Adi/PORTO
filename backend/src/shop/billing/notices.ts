import { randomUUID } from "node:crypto";
import { and, eq, lt, lte } from "drizzle-orm";
import { notices, orders } from "../../db/schema/shop.js";
import { sendMail } from "../../lib/mailer.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import { isStaff, noticeMail, type NoticeKind } from "./notice-mail.js";

export async function notify(db: ShopDb, orderId: number, kind: NoticeKind, entity = orderId) {
  await db.insert(notices).values({ orderId, kind, dedup: [orderId, kind, entity].join(":") }).onConflictDoNothing();
}
export async function sendNext(db: ShopDb, deliver = sendMail) {
  const lease = randomUUID();
  const job = await db.transaction(async tx => {
    const [next] = await tx.select().from(notices).where(and(lte(notices.retryAt, new Date()), lt(notices.attempts, 8)))
      .orderBy(notices.id).limit(1).for("update", { skipLocked: true });
    if (!next) return;
    await tx.update(notices).set({ lease, attempts: next.attempts + 1, retryAt: new Date(Date.now() + 300_000) })
      .where(eq(notices.id, next.id));
    return next;
  });
  if (!job) return false;
  const [order] = await db.select().from(orders).where(eq(orders.id, job.orderId));
  const where = and(eq(notices.id, job.id), eq(notices.lease, lease));
  try {
    const to = isStaff(job.kind) ? process.env.ADMIN_EMAIL : order.customerEmail;
    if (!to) throw Error("NO_TO");
    const mail = await noticeMail(db, order, job.kind as NoticeKind, Number(job.dedup.split(":")[2]));
    await deliver({ to, ...mail, messageId: "<shop-" + job.id + "@shop.pawa.my.id>" });
    await db.update(notices).set({ retryAt: null, lease: null, sentAt: new Date() }).where(where);
  } catch {
    await db.update(notices).set({ lease: null, retryAt: new Date(Date.now() + 5000 * 2 ** Math.min(job.attempts, 10)) }).where(where);
  }
  return true;
}

/** Production tidak punya worker terpisah, jadi email pesanan dikirim dari proses API. Lease mencegah kirim ganda. */
export function startNoticeSender(db: ShopDb) {
  const { env, local } = shopConfig();
  if (local || !env.SHOP_SEND_EMAILS) return;
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try { for (let i = 0; i < 20 && await sendNext(db); i++); }
    catch { console.warn("[shop] email queue failed"); }
    finally { busy = false; }
  }, 15_000).unref();
}
