import { createHash } from "node:crypto";
import { and, desc, eq, inArray, lte } from "drizzle-orm";
import { gateways, orderItems, orders, paymentHistory, payments, providerOrders, providers, statusHistory, webhooks } from "../../db/schema/shop.js";
import type { ShopDb } from "../database.js";
import { initialize } from "./checkout.js";
import { dokuConfigured } from "./doku.js";
import { gateway, isLiveGateway, type Payment } from "./gateway.js";
import { notify } from "./notices.js";
import { postPayment } from "../journal.js";

export async function reconcile(db: ShopDb, attempt: Payment, source: string, cancel = false) {
  const p = await initialize(db, attempt);
  const api = gateway(db, p.paymentGateway);
  if (cancel) {
    if (p.status !== "PENDING" || !api.capabilities.cancel) throw Error("INVALID_STATE");
    await api.cancelPayment(p);
  }
  const result = await api.getPaymentStatus(p);
  if (result.reference !== p.merchantReference || result.externalId !== p.externalPaymentId ||
      result.amount !== p.totalAmount || result.currency !== p.currency) throw Error("MISMATCH");
  return db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, p.orderId)).for("update");
    const [current] = await tx.select().from(payments).where(eq(payments.id, p.id)).for("update");
    const [last] = await tx.select({ id: payments.id }).from(payments).where(eq(payments.orderId, order.id))
      .orderBy(desc(payments.id)).limit(1);
    const now = new Date();
    const next = result.status;
    // No regression on delayed notifications. Refunds settle through the refund ledger.
    if (current.paidAt) return current;
    const lateCheck = now.getTime() - p.expiredAt!.getTime() < 86400000 ? new Date(now.getTime() + 900000) : null;
    if (current.status !== "PENDING" && next !== "PAID") {
      await tx.update(payments).set({ nextCheckAt: lateCheck }).where(eq(payments.id, p.id));
      return current;
    }
    if (next === "PENDING") {
      const nextCheckAt = new Date(Math.min(now.getTime() + 60000, Math.max(now.getTime() + 1000, p.expiredAt!.getTime())));
      await tx.update(payments).set({ nextCheckAt }).where(eq(payments.id, p.id));
      return current;
    }
    if (next === "REFUNDED" || next === "PARTIALLY_REFUNDED") throw Error("MISMATCH");
    const paid = next === "PAID";
    if (paid && !result.paidAt) throw Error("MISMATCH");
    const accepted = paid && !order.paidAt;
    const late = accepted && (current.status !== "PENDING" || last.id !== p.id ||
      order.status !== "WAITING_PAYMENT" || result.paidAt! > current.expiredAt!);
    const reviewReason = paid && !accepted ? "DUPLICATE_PAYMENT" : late ? "LATE_PAYMENT" : null;
    const [updated] = await tx.update(payments).set({
      accepted, reviewReason, status: next, externalStatus: next, paidAt: paid ? result.paidAt : null,
      failedAt: next === "FAILED" ? now : null, cancelledAt: next === "CANCELLED" ? now : null,
      nextCheckAt: paid ? null : lateCheck,
    }).where(eq(payments.id, current.id)).returning();
    await tx.insert(paymentHistory).values({ paymentId: p.id, previousStatus: current.status, currentStatus: next, source, description: reviewReason });
    if (paid) await postPayment(tx, updated, order);
    if (reviewReason) await notify(tx, order.id, "ADMIN", p.id);
    if (order.paidAt || (!paid && last.id !== p.id)) return updated;
    const live = isLiveGateway(p.paymentGateway);
    const status = next === "PAID" ? (late || live ? "MANUAL_REVIEW" : "PROCESSING") : next;
    await tx.update(orders).set({ status, paymentStatus: next, paidAt: updated.paidAt,
      cancelledAt: updated.cancelledAt, grandTotal: p.totalAmount!, customerFee: p.customerFee, paymentFee: p.merchantFee })
      .where(eq(orders.id, order.id));
    await tx.insert(statusHistory).values({ orderId: order.id, previousStatus: order.status, currentStatus: status, description: reviewReason });
    if (paid) await notify(tx, order.id, "PAID", p.id);
    if (late) await notify(tx, order.id, "REVIEW");
    if (next === "EXPIRED") await notify(tx, order.id, "EXPIRED", p.id);
    if (status === "PROCESSING") {
      const lines = await tx.select({ id: orderItems.id, provider: providers.code }).from(orderItems)
        .innerJoin(providerOrders, eq(providerOrders.orderItemId, orderItems.id))
        .innerJoin(providers, eq(providers.id, providerOrders.providerId)).where(eq(orderItems.orderId, order.id));
      if (!lines.length || lines.some(l => l.provider !== "demo")) throw Error("DISABLED");
      // Hanya gateway uji yang sampai di sini, jadi pembayarannya tidak boleh memicu supplier asli.
      // Durable outbox. One job per order item, created at checkout with a permanent upstream key.
      await tx.update(orderItems).set({ status: "READY" }).where(eq(orderItems.orderId, order.id));
      await tx.update(providerOrders).set({ status: "READY", nextRetryAt: now }).where(and(
        inArray(providerOrders.orderItemId, lines.map(l => l.id)), eq(providerOrders.status, "WAITING")));
      await notify(tx, order.id, "PROCESSING");
    }
    // Pembelian live belum ada. Pesanan asli yang lunas berhenti di peninjauan admin dan tidak pernah membeli ke supplier.
    if (paid && live && !late) {
      const items = tx.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.orderId, order.id));
      await tx.update(providerOrders).set({ status: "REVIEW", lastError: "MANUAL_FULFILLMENT" }).where(inArray(providerOrders.orderItemId, items));
      await tx.update(orderItems).set({ status: "REVIEW" }).where(eq(orderItems.orderId, order.id));
      await notify(tx, order.id, "FULFILL");
    }
    return updated;
  });
}

export async function processEvent(db: ShopDb, id: number) {
  const [row] = await db.select().from(webhooks).where(eq(webhooks.id, id));
  if (!row || !row.signatureValid || row.processedAt) return;
  const attempts = row.processingAttempts + 1;
  const where = and(eq(webhooks.id, id), eq(webhooks.processingAttempts, row.processingAttempts));
  const data = row.sanitizedPayload;
  const [p] = await db.select().from(payments).where(and(
    eq(payments.paymentGatewayId, row.paymentGatewayId), eq(payments.merchantReference, data.reference)));
  const fields = { processingAttempts: attempts, paymentId: p?.id ?? null };
  try {
    if (!p || !p.externalPaymentId) throw Error("WAITING");
    if (p.totalAmount !== data.amount || p.externalPaymentId !== data.externalId || p.currency !== data.currency) throw Error("MISMATCH");
    const checked = await reconcile(db, p, "webhook");
    if (row.eventType === "PAID" && !checked.paidAt && gateway(db, p.paymentGateway).capabilities.delayedStatus) throw Error("WAITING");
    await db.update(webhooks).set({ ...fields, processingStatus: "DONE", processedAt: new Date(), retryAt: null, errorMessage: null }).where(where);
  } catch (err) {
    const invalid = err instanceof Error && err.message === "MISMATCH";
    const stop = invalid || attempts >= 8;
    await db.update(webhooks).set({ ...fields, processingStatus: stop ? "REJECTED" : "RETRY",
      errorMessage: invalid ? "MISMATCH" : "CHECK_FAILED", processedAt: stop ? new Date() : null,
      retryAt: stop ? null : new Date(Date.now() + 2000 * 2 ** attempts) }).where(where);
  }
}

export async function webhook(db: ShopDb, code: string, raw: string, headers: Headers) {
  const api = gateway(db, code);
  const [g] = await db.select().from(gateways).where(eq(gateways.code, code));
  if (!g || !api.capabilities.webhook) throw Error("DISABLED");
  if (!api.verifyWebhook(raw, headers)) {
    // Do not let unauthenticated bodies reserve genuine event IDs or enter the retry queue.
    await db.insert(webhooks).values({
      paymentGatewayId: g.id, eventType: "UNVERIFIED", signatureValid: false, sanitizedPayload: {},
      deduplicationKey: code + ":invalid:" + createHash("sha256").update(raw).digest("hex"),
      processingStatus: "REJECTED", processedAt: new Date(), errorMessage: "SIGNATURE",
    }).onConflictDoNothing();
    throw Error("SIGNATURE");
  }
  const e = api.parseWebhook(raw, headers);
  if (!e) return { duplicate: false, status: "IGNORED" };
  if (Math.abs(Date.now() - e.timestamp) > 300000) throw Error("STALE");
  const { reference, externalId, amount, currency } = e;
  const [entry] = await db.insert(webhooks).values({
    paymentGatewayId: g.id, externalEventId: e.eventId, deduplicationKey: code + ":" + e.eventId,
    eventType: e.status, sanitizedPayload: { reference, externalId, amount, currency },
    signatureValid: true, processingStatus: "RECEIVED", retryAt: new Date(),
  }).onConflictDoNothing().returning();
  if (!entry) return { duplicate: true };
  await processEvent(db, entry.id);
  const [saved] = await db.select().from(webhooks).where(eq(webhooks.id, entry.id));
  return { duplicate: false, status: saved.processingStatus };
}

export async function sweep(db: ShopDb) {
  const now = new Date();
  const pending = await db.select().from(webhooks).where(lte(webhooks.retryAt, now)).orderBy(webhooks.retryAt).limit(20);
  for (const event of pending) await processEvent(db, event.id);
  const rows = await db.select().from(payments).where(lte(payments.nextCheckAt, now)).orderBy(payments.nextCheckAt).limit(30);
  for (const p of rows) {
    try { await reconcile(db, p, "scheduler"); }
    catch {
      await db.update(payments).set({ nextCheckAt: new Date(Date.now() + 60000) })
        .where(and(eq(payments.id, p.id), eq(payments.status, p.status)));
    }
  }
}

/** Production tidak punya worker terpisah, jadi pembayaran asli diperiksa di proses API. Aman bila lebih dari satu proses berjalan. */
export function startPaymentSweeper(db: ShopDb) {
  if (!dokuConfigured("live")) return;
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await sweep(db); }
    catch { console.warn("[shop] payment check failed"); }
    finally { busy = false; }
  }, 15_000).unref();
}
