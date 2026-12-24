import { randomUUID } from "node:crypto";
import { and, eq, lt, lte } from "drizzle-orm";
import { notices, orders } from "../../db/schema/shop.js";
import { sendMail } from "../../lib/mailer.js";
import type { ShopDb } from "../database.js";

const templates = {
  INVOICE: "Invoice baru tersedia. Buka halaman pesanan untuk melihat nominal dan batas pembayaran.",
  PAID: "Pembayaran berhasil diverifikasi.",
  EXPIRED: "Waktu pembayaran telah berakhir. Periksa pesanan sebelum mencoba lagi.",
  PROCESSING: "Produk digital sedang diproses.",
  COMPLETED: "Produk sudah siap. Masuk ke akunmu untuk membuka produk.",
  REFUND_PROCESSING: "Pengembalian dana sedang diproses.",
  REFUND_COMPLETED: "Pengembalian dana sudah diproses.",
  REVIEW: "Pesanan perlu diperiksa oleh tim PAWA.",
  ADMIN: "Tinjau transaksi ini sebelum melakukan tindakan lanjutan.",
};
export async function notify(db: ShopDb, orderId: number, kind: keyof typeof templates, entity = orderId) {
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
    const to = job.kind === "ADMIN" ? process.env.ADMIN_EMAIL : order.customerEmail;
    if (!to) throw Error("NO_TO");
    const subject = "PAWA Shop · " + order.invoiceNumber;
    const text = templates[job.kind as keyof typeof templates] + "\n" + order.invoiceNumber +
      (job.kind === "ADMIN" ? "" : "\nhttps://shop.pawa.my.id/orders/" + order.invoiceNumber);
    await deliver({ to, subject, text, messageId: "<shop-" + job.id + "@shop.pawa.my.id>" });
    await db.update(notices).set({ retryAt: null, lease: null, sentAt: new Date() }).where(where);
  } catch {
    await db.update(notices).set({ lease: null, retryAt: new Date(Date.now() + 5000 * 2 ** Math.min(job.attempts, 10)) }).where(where);
  }
  return true;
}
