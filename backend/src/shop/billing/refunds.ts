import { and, eq, inArray, lte, notInArray } from "drizzle-orm";
import { z } from "zod";
import { deliveries, financialAudit, orderItems, orders, paymentHistory, payments, providerOrders, refundLines, refunds, statusHistory } from "../../db/schema/shop.js";
import type { ShopDb } from "../database.js";
import { refreshOrder } from "../fulfillment.js";
import { postRefundApproved, postRefundFailed, postRefundPaid } from "../journal.js";
import { perUnit } from "../pricing.js";
import { readSettings } from "../settings.js";
import { gateway, guardGateway } from "./gateway.js";
import { notify } from "./notices.js";

const positive = z.string().regex(/^[1-9]\d{0,23}$/);
export const refundDto = z.strictObject({
  paymentId: z.int().positive(), idempotencyKey: z.uuid(), amount: positive,
  reason: z.string().trim().min(3).max(300),
  // Alokasi per item. Refund penuh tanpa rincian dialokasikan ke semua unit secara otomatis.
  lines: z.array(z.strictObject({ orderItemId: z.int().positive(), quantity: z.int().min(1).max(100), amount: positive })).max(25).default([]),
}).refine(v => new Set(v.lines.map(l => l.orderItemId)).size === v.lines.length);
const open = notInArray(refunds.status, ["REJECTED", "FAILED"]);
type Order = typeof orders.$inferSelect;
type Payment = typeof payments.$inferSelect;
type RefundLine = { orderItemId: number; quantity: number; amount: string };

/** Nilai yang benar-benar dibayar pembeli untuk sejumlah unit terakhir suatu item, setelah diskon. */
const paidFor = (item: typeof orderItems.$inferSelect) => perUnit((BigInt(item.subtotal) - BigInt(item.discountShare)).toString(), item.quantity).map(BigInt);

async function eligible(tx: ShopDb, order: Order, p: Payment) {
  if (!p.totalAmount || !p.paidAt) throw Error("INVALID_STATE");
  if (!p.accepted) return;
  const items = await tx.select({ status: providerOrders.status }).from(providerOrders)
    .innerJoin(orderItems, eq(orderItems.id, providerOrders.orderItemId)).where(eq(orderItems.orderId, order.id));
  // Selama pengiriman berjalan, hak refund belum pasti.
  if (order.status === "PROCESSING" || items.some(i => ["CLAIMED", "POLLING"].includes(i.status))
    || (order.status === "PARTIALLY_COMPLETED" && items.some(i => i.status === "READY"))) throw Error("INVALID_STATE");
}

async function allocate(tx: ShopDb, order: Order, p: Payment, amount: string, requested: RefundLine[]): Promise<RefundLine[]> {
  if (!p.accepted) { if (requested.length) throw Error("INVALID_STATE"); return []; }
  const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(orderItems.id);
  const taken = await tx.select({ itemId: refundLines.orderItemId, quantity: refundLines.quantity, amount: refundLines.amount }).from(refundLines)
    .innerJoin(refunds, eq(refunds.id, refundLines.refundId)).where(and(eq(refunds.orderId, order.id), open));
  const lines = requested.length || amount !== p.totalAmount || taken.length ? requested
    : items.map(i => ({ orderItemId: i.id, quantity: i.quantity, amount: (BigInt(i.subtotal) - BigInt(i.discountShare)).toString() })).filter(l => l.amount !== "0");
  let sum = BigInt(0);
  for (const line of lines) {
    const item = items.find(i => i.id === line.orderItemId);
    if (!item) throw Error("NOT_FOUND");
    const prior = taken.filter(t => t.itemId === item.id);
    const used = prior.reduce((n, t) => n + t.quantity, 0);
    if (used + line.quantity > item.quantity) throw Error("REFUND_LIMIT");
    const values = paidFor(item);
    const ceiling = values.slice(0, used + line.quantity).reduce((a, b) => a + b, BigInt(0)) - prior.reduce((n, t) => n + BigInt(t.amount), BigInt(0));
    if (BigInt(line.amount) > ceiling) throw Error("REFUND_LIMIT");
    sum += BigInt(line.amount);
  }
  // Selisih di atas alokasi item hanya boleh berasal dari biaya yang dibayar pembeli.
  if (lines.length && (sum > BigInt(amount) || BigInt(amount) - sum > BigInt(p.customerFee))) throw Error("REFUND_ALLOCATION");
  return lines;
}

export async function requestRefund(db: ShopDb, actor: string, input: z.input<typeof refundDto>) {
  const { lines: requested, ...data } = refundDto.parse(input);
  const [found] = await db.select().from(payments).where(eq(payments.id, data.paymentId));
  if (!found) throw Error("NOT_FOUND");
  const api = gateway(db, found.paymentGateway);
  return db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, found.orderId)).for("update");
    const [p] = await tx.select().from(payments).where(eq(payments.id, data.paymentId)).for("update");
    const [prior] = await tx.select().from(refunds).where(eq(refunds.idempotencyKey, data.idempotencyKey));
    if (prior) {
      if (prior.paymentId !== p.id || prior.amount !== data.amount || prior.reason !== data.reason) throw Error("KEY_CONFLICT");
      return prior;
    }
    await eligible(tx, order, p);
    if (!api.capabilities.refund || (!api.capabilities.partialRefund && data.amount !== p.totalAmount)) throw Error("CAPABILITY_UNAVAILABLE");
    const previous = await tx.select().from(refunds).where(and(eq(refunds.paymentId, p.id), open));
    const reserved = previous.reduce((n, r) => n + BigInt(r.amount), BigInt(0));
    if (reserved + BigInt(data.amount) > BigInt(p.totalAmount!)) throw Error("REFUND_LIMIT");
    const lines = await allocate(tx, order, p, data.amount, requested);
    const [r] = await tx.insert(refunds).values({ ...data, orderId: p.orderId, requestedBy: actor, status: "REQUESTED" }).returning();
    if (lines.length) await tx.insert(refundLines).values(lines.map(l => ({ ...l, refundId: r.id })));
    await tx.insert(financialAudit).values({ actor, action: "REFUND_REQUESTED", entity: "refund:" + r.id, details: { amount: data.amount, reason: data.reason, lines } });
    return r;
  });
}

export const decisionDto = z.strictObject({ approve: z.boolean(), note: z.string().trim().min(3).max(300) });
export async function decideRefund(db: ShopDb, actor: string, refundId: number, input: z.infer<typeof decisionDto>) {
  const { approve, note } = decisionDto.parse(input);
  return db.transaction(async tx => {
    const [found] = await tx.select({ orderId: refunds.orderId }).from(refunds).where(eq(refunds.id, refundId));
    if (!found) throw Error("NOT_FOUND");
    // Urutan kunci sama dengan jalur lain: order, payment, lalu refund.
    const [order] = await tx.select().from(orders).where(eq(orders.id, found.orderId)).for("update");
    const [r] = await tx.select().from(refunds).where(eq(refunds.id, refundId)).for("update");
    if (r.status !== "REQUESTED") throw Error("INVALID_STATE");
    const { settings } = await readSettings(tx);
    if (approve && settings.refundFourEyes && r.requestedBy === actor) throw Error("FOUR_EYES");
    const [p] = await tx.select().from(payments).where(eq(payments.id, r.paymentId)).for("update");
    if (approve) await eligible(tx, order, p);
    const [saved] = await tx.update(refunds).set({ status: approve ? "APPROVED" : "REJECTED", processedBy: actor, decidedAt: new Date(),
      decisionNote: note, retryAt: approve ? new Date() : null }).where(eq(refunds.id, refundId)).returning();
    await tx.insert(financialAudit).values({ actor, action: approve ? "REFUND_APPROVED" : "REFUND_REJECTED", entity: "refund:" + refundId, details: { amount: r.amount, note } });
    if (!approve) return saved;
    await postRefundApproved(tx, saved, order, actor);
    // Unit yang direfund sebelum terkirim tidak boleh dibeli lagi.
    const lines = await tx.select().from(refundLines).where(eq(refundLines.refundId, refundId));
    for (const line of lines) {
      const [job] = await tx.select().from(providerOrders).where(eq(providerOrders.orderItemId, line.orderItemId)).for("update");
      const units = await tx.select({ id: deliveries.id }).from(deliveries).where(and(eq(deliveries.providerOrderId, job.id), eq(deliveries.status, "DELIVERED")));
      if (job.status === "DELIVERED" || line.quantity < job.quantity - units.length) continue;
      await tx.update(providerOrders).set({ status: "CANCELLED", nextRetryAt: null }).where(eq(providerOrders.id, job.id));
      await tx.update(orderItems).set({ status: "CANCELLED" }).where(eq(orderItems.id, line.orderItemId));
      await tx.update(deliveries).set({ status: "CANCELLED" }).where(and(eq(deliveries.providerOrderId, job.id), notInArray(deliveries.status, ["DELIVERED"])));
    }
    if (p.accepted && order.status === "MANUAL_REVIEW") await refreshOrder(tx, order, new Date(), { actor, description: note });
    await notify(tx, p.orderId, "REFUND_PROCESSING", refundId);
    return saved;
  });
}

const maxAttempts = 8;
async function finish(db: ShopDb, refundId: number, p: Payment, externalRefundId: string) {
  const receipt = await gateway(db, p.paymentGateway).getPaymentStatus(p);
  await db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, p.orderId)).for("update");
    const [current] = await tx.select().from(payments).where(eq(payments.id, p.id)).for("update");
    const [done] = await tx.update(refunds).set({ externalRefundId, status: "COMPLETED", completedAt: new Date(), retryAt: null, reviewReason: null })
      .where(and(eq(refunds.id, refundId), eq(refunds.status, "PROCESSING"))).returning();
    if (!done) return;
    const credits = await tx.select().from(refunds).where(and(eq(refunds.paymentId, p.id), eq(refunds.status, "COMPLETED")));
    const total = credits.reduce((n, r) => n + BigInt(r.amount), BigInt(0));
    if (receipt.reference !== p.merchantReference || receipt.amount !== p.totalAmount || receipt.currency !== p.currency ||
        receipt.externalId !== p.externalPaymentId || total > BigInt(receipt.credited)) throw Error("MISMATCH");
    const status = total === BigInt(p.totalAmount!) ? "REFUNDED" : "PARTIALLY_REFUNDED";
    await tx.update(payments).set({ status, externalStatus: receipt.status,
      reviewReason: status === "REFUNDED" ? null : p.reviewReason }).where(eq(payments.id, p.id));
    await tx.insert(paymentHistory).values({ paymentId: p.id, previousStatus: current.status, currentStatus: status,
      source: "refund", description: externalRefundId });
    await postRefundPaid(tx, done, order);
    if (p.accepted) {
      await tx.update(orders).set({ paymentStatus: status, ...(status === "REFUNDED" && { status }) }).where(eq(orders.id, order.id));
      if (status === "REFUNDED") await tx.insert(statusHistory).values({
        orderId: order.id, previousStatus: order.status, currentStatus: status });
    }
    await notify(tx, order.id, "REFUND_COMPLETED", refundId);
  });
}

export async function refundNext(db: ShopDb) {
  const job = await db.transaction(async tx => {
    const [r] = await tx.select().from(refunds).where(and(inArray(refunds.status, ["APPROVED", "PROCESSING"]), lte(refunds.retryAt, new Date())))
      .orderBy(refunds.retryAt).limit(1).for("update", { skipLocked: true });
    if (!r) return;
    await tx.update(refunds).set({ status: "PROCESSING", attempts: r.attempts + 1, retryAt: new Date(Date.now() + 90_000) }).where(eq(refunds.id, r.id));
    return { ...r, attempts: r.attempts + 1 };
  });
  if (!job) return false;
  const [{ p, origin }] = await db.select({ p: payments, origin: orders.origin }).from(payments).innerJoin(orders, eq(orders.id, payments.orderId)).where(eq(payments.id, job.paymentId));
  const where = and(eq(refunds.id, job.id), eq(refunds.status, "PROCESSING"), eq(refunds.attempts, job.attempts));
  let sent = false;
  try {
    guardGateway("refund", origin, p.paymentGateway);
    const api = gateway(db, p.paymentGateway);
    // Percobaan sebelumnya mungkin sudah berhasil di gateway. Tanpa jaminan replay, tanyakan dulu.
    let known = job.status === "PROCESSING" && !api.capabilities.refundReplaySafe ? await api.getRefund(p, job.idempotencyKey) : null;
    if (!known) {
      sent = true;
      known = { id: await api.refundPayment(p, job.amount, job.idempotencyKey), amount: job.amount };
    }
    if (known.amount !== job.amount) throw Error("MISMATCH");
    await finish(db, job.id, p, known.id);
  } catch (error) {
    const code = error instanceof Error && /^[A-Z_:]+$/i.test(error.message) ? error.message : "CHECK_FAILED";
    const stop = code === "MISMATCH" || code.startsWith("EFFECT_BLOCKED") || job.attempts >= maxAttempts;
    // Dana tetap dicadangkan. Hasil yang belum pasti ditahan untuk rekonsiliasi, bukan ditandai gagal.
    await db.update(refunds).set(stop ? { retryAt: null, reviewReason: sent ? "REFUND_UNCERTAIN" : code }
      : { retryAt: new Date(Date.now() + 5000 * 2 ** Math.min(job.attempts, 10)) }).where(where);
    if (stop) await notify(db, p.orderId, "ADMIN", job.id);
  }
  return true;
}

export const recheckDto = z.strictObject({ failIfMissing: z.boolean().default(false), note: z.string().trim().min(3).max(300) });
/** Rekonsiliasi refund yang ditahan. Gagal hanya bila gateway memastikan refund tidak pernah dibuat. */
export async function recheckRefund(db: ShopDb, actor: string, refundId: number, input: z.input<typeof recheckDto>) {
  const { failIfMissing, note } = recheckDto.parse(input);
  const [r] = await db.select().from(refunds).where(eq(refunds.id, refundId));
  if (!r) throw Error("NOT_FOUND");
  if (r.status !== "PROCESSING" || !r.reviewReason) throw Error("INVALID_STATE");
  const [p] = await db.select().from(payments).where(eq(payments.id, r.paymentId));
  const known = await gateway(db, p.paymentGateway).getRefund(p, r.idempotencyKey);
  await db.insert(financialAudit).values({ actor, action: "REFUND_RECHECK", entity: "refund:" + refundId, details: { found: Boolean(known), failIfMissing, note } });
  if (known) {
    if (known.amount !== r.amount) throw Error("MISMATCH");
    await finish(db, refundId, p, known.id);
  } else await db.transaction(async tx => {
    const [saved] = await tx.update(refunds).set(failIfMissing ? { status: "FAILED", retryAt: null }
      : { reviewReason: null, attempts: 0, retryAt: new Date() }).where(and(eq(refunds.id, refundId), eq(refunds.status, "PROCESSING"))).returning();
    if (saved && failIfMissing) await postRefundFailed(tx, saved, actor);
  });
  return (await db.select().from(refunds).where(eq(refunds.id, refundId)))[0];
}
