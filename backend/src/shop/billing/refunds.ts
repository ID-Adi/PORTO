import { and, eq, inArray, lte, ne } from "drizzle-orm";
import { z } from "zod";
import { orders, orderItems, providerOrders, payments, refunds, paymentHistory, statusHistory, financialAudit } from "../../db/schema/shop.js";
import type { ShopDb } from "../database.js";
import { gateway } from "./gateway.js";
import { notify } from "./notices.js";

export const refundDto = z.strictObject({
  paymentId: z.int().positive(), idempotencyKey: z.uuid(), amount: z.string().regex(/^[1-9]\d{0,23}$/),
  reason: z.string().trim().min(3).max(300),
});
export async function requestRefund(db: ShopDb, actor: string, input: z.infer<typeof refundDto>) {
  const data = refundDto.parse(input);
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
    if (!p.totalAmount || !p.paidAt || !api.capabilities.refund || (!api.capabilities.partialRefund && data.amount !== p.totalAmount)
      || (p.accepted && ["PROCESSING","PARTIALLY_COMPLETED"].includes(order.status))) throw Error("INVALID_STATE");
    if (p.accepted && order.status === "MANUAL_REVIEW") {
      const [active] = await tx.select({ id: providerOrders.id }).from(providerOrders)
        .innerJoin(orderItems, eq(orderItems.id, providerOrders.orderItemId))
        .where(and(eq(orderItems.orderId, order.id), inArray(providerOrders.status, ["CLAIMED", "POLLING"]))).limit(1);
      if (active) throw Error("INVALID_STATE");
    }
    const previous = await tx.select().from(refunds).where(and(eq(refunds.paymentId, p.id), ne(refunds.status, "REJECTED")));
    const reserved = previous.reduce((n, r) => n + BigInt(r.amount), BigInt(0));
    if (reserved + BigInt(data.amount) > BigInt(p.totalAmount)) throw Error("REFUND_LIMIT");
    const [r] = await tx.insert(refunds).values({ ...data, orderId: p.orderId, requestedBy: actor, processedBy: actor,
      status: "APPROVED", retryAt: new Date() }).returning();
    await tx.insert(financialAudit).values({ actor, action: "REFUND_APPROVED", entity: String(r.id), details: { amount: data.amount } });
    await notify(tx, p.orderId, "REFUND_PROCESSING", r.id);
    return r;
  });
}

export async function refundNext(db: ShopDb) {
  const job = await db.transaction(async tx => {
    const [r] = await tx.select().from(refunds).where(and(lte(refunds.retryAt, new Date()),
      inArray(refunds.status, ["APPROVED","PROCESSING"]))).orderBy(refunds.id).limit(1).for("update", { skipLocked: true });
    if (!r) return;
    await tx.update(refunds).set({ status: "PROCESSING", attempts: r.attempts + 1, retryAt: new Date(Date.now() + 120000) }).where(eq(refunds.id, r.id));
    return r;
  });
  if (!job) return false;
  const [p] = await db.select().from(payments).where(eq(payments.id, job.paymentId));
  try {
    const api = gateway(db, p.paymentGateway);
    const externalRefundId = await api.refundPayment(p, job.amount, job.idempotencyKey);
    const receipt = await api.getPaymentStatus(p);
    if (receipt.reference !== p.merchantReference || receipt.amount !== p.totalAmount || receipt.currency !== p.currency ||
        receipt.externalId !== p.externalPaymentId || BigInt(receipt.credited) < BigInt(job.amount)) throw Error("MISMATCH");
    await db.transaction(async tx => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, p.orderId)).for("update");
      const [current] = await tx.select().from(payments).where(eq(payments.id, p.id)).for("update");
      const [done] = await tx.update(refunds).set({ externalRefundId, status: "COMPLETED", completedAt: new Date(), retryAt: null })
        .where(and(eq(refunds.id, job.id), eq(refunds.status, "PROCESSING"))).returning();
      if (!done) return;
      const credits = await tx.select().from(refunds).where(and(eq(refunds.paymentId, p.id), eq(refunds.status, "COMPLETED")));
      const total = credits.reduce((n, r) => n + BigInt(r.amount), BigInt(0));
      if (total > BigInt(receipt.credited)) throw Error("MISMATCH");
      const status = total === BigInt(p.totalAmount!) ? "REFUNDED" : "PARTIALLY_REFUNDED";
      await tx.update(payments).set({ status, externalStatus: receipt.status,
        reviewReason: status === "REFUNDED" ? null : p.reviewReason }).where(eq(payments.id, p.id));
      await tx.insert(paymentHistory).values({ paymentId: p.id, previousStatus: current.status, currentStatus: status,
        source: "refund", description: externalRefundId });
      if (p.accepted) {
        await tx.update(orders).set({ paymentStatus: status, ...(status === "REFUNDED" && { status }) }).where(eq(orders.id, order.id));
        if (status === "REFUNDED") await tx.insert(statusHistory).values({
          orderId: order.id, previousStatus: order.status, currentStatus: status });
      }
      await notify(tx, order.id, "REFUND_COMPLETED", job.id);
    });
  } catch {
    await db.update(refunds).set({ retryAt: new Date(Date.now() + 5000 * 2 ** Math.min(job.attempts, 10)) })
      .where(and(eq(refunds.id, job.id), eq(refunds.status, "PROCESSING")));
  }
  return true;
}
