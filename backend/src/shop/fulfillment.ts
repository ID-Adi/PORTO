import Decimal from "decimal.js-light";
import { notify } from "./billing/notices.js";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import {
  deliveries, mockLedger, orderItems, orders, payments, providerOrders as jobs, providers, statusHistory,
} from "../db/schema/shop.js";
import type { ShopDb } from "./database.js";
import { realized } from "./pricing.js";
import { ProviderError, orderDto, type DigitalProductProvider, type SupplierOrder } from "./providers/contract.js";
import { demoEnabled } from "./providers/index.js";
import { seal, unseal } from "./secrets.js";

type Job = typeof jobs.$inferSelect;
const unit = z.object({
  deliveredKey: z.string().nullable(), activationEmail: z.email().nullable(),
  activationInstructions: z.array(z.json()), activationEta: z.string().nullable(),
});
const readEmails = (job: Job) => job.activationEmailsEncrypted
  ? z.array(z.email()).parse(unseal(job.activationEmailsEncrypted, job.idempotencyKey)) : [];

async function claim(db: ShopDb) {
  return db.transaction(async tx => {
    const now = new Date();
    const [candidate] = await tx.select({ job: jobs, line: orderItems, code: providers.code, reference: payments.merchantReference })
      .from(jobs).innerJoin(orderItems, eq(orderItems.id, jobs.orderItemId))
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .innerJoin(payments, eq(payments.orderId, orders.id))
      .innerJoin(providers, eq(providers.id, jobs.providerId))
      .where(and(
        eq(orders.paymentStatus, "PAID"), inArray(orders.status, ["PROCESSING", "PARTIALLY_COMPLETED"]), eq(payments.accepted, true), eq(payments.status, "PAID"),
        eq(payments.totalAmount, orders.grandTotal), eq(payments.currency, orders.currency),
        inArray(jobs.status, ["READY", "CLAIMED", "POLLING"]), lte(jobs.nextRetryAt, now),
      )).orderBy(asc(jobs.nextRetryAt), asc(jobs.id)).limit(1)
      .for("update", { of: jobs, skipLocked: true });
    if (!candidate) return;
    const claimToken = randomUUID();
    await tx.update(jobs).set({
      status: "CLAIMED", claimToken, nextRetryAt: new Date(now.getTime() + 90_000), lastCheckedAt: now,
    }).where(eq(jobs.id, candidate.job.id));
    return { ...candidate, claimToken };
  });
}
type Claim = NonNullable<Awaited<ReturnType<typeof claim>>>;

async function persistUnits(tx: ShopDb, job: Job, result: SupplierOrder, now: Date) {
  const done = result.status === "delivered";
  const keys = result.deliveredKeys?.length ? result.deliveredKeys : result.deliveredKey ? [result.deliveredKey] : [];
  const emails = readEmails(job);
  if (done && (keys.length !== job.quantity || new Set(keys).size !== job.quantity)) throw new ProviderError("INVALID");
  if (result.activation?.emails && emails.join("\n") !== result.activation.emails.join("\n")) throw new ProviderError("INVALID");
  if (!done && !result.activation && !result.activationInstructions?.length) return;

  const existing = await tx.select().from(deliveries).where(eq(deliveries.providerOrderId, job.id));
  for (let i = 0; i < job.quantity; i++) {
    const binding = `${job.idempotencyKey}:${i}`;
    const old = existing.find(d => d.unitIndex === i);
    const prior = old && unit.parse(unseal(old.payloadEncrypted, binding));
    const payloadEncrypted = seal({
      deliveredKey: done ? keys[i] : null, activationEmail: emails[i] ?? null,
      activationInstructions: result.activationInstructions?.length
        ? result.activationInstructions : prior?.activationInstructions ?? [],
      activationEta: result.activation?.eta ?? prior?.activationEta ?? null,
    }, binding);
    const data = { payloadEncrypted, status: done ? "DELIVERED" : "POLLING", deliveredAt: done ? now : null } as const;
    await tx.insert(deliveries).values({ providerOrderId: job.id, unitIndex: i, deliveryType: job.deliveryType, ...data })
      .onConflictDoUpdate({ target: [deliveries.providerOrderId, deliveries.unitIndex], set: data });
  }
}

async function settle(db: ShopDb, claim: Claim, outcome: SupplierOrder | ProviderError) {
  const { job, line, claimToken } = claim;
  await db.transaction(async tx => {
    const [parent] = await tx.select().from(orders).where(eq(orders.id, line.orderId)).for("update");
    const [current] = await tx.select().from(jobs).where(and(
      eq(jobs.id, job.id), eq(jobs.claimToken, claimToken), eq(jobs.status, "CLAIMED"),
    )).for("update");
    if (!current) return;
    const now = new Date();
    let state: Job["status"];
    let patch: Partial<Job> = {};
    if (outcome instanceof ProviderError) {
      const retryCount = job.retryCount + 1;
      state = outcome.retryable && retryCount <= 5 ? (job.externalOrderId ? "POLLING" : "READY") : "REVIEW";
      patch = { retryCount, lastError: outcome.message,
        nextRetryAt: new Date(now.getTime() + Math.max(outcome.waitMs, 5000 * 2 ** Math.min(retryCount, 8))) };
    } else {
      const result = outcome;
      if (result.product.id !== job.externalProductId || result.quantity !== job.quantity ||
          (job.externalOrderId && job.externalOrderId !== result.orderId)) throw new ProviderError("INVALID");
      state = result.status === "failed" ? "REVIEW" : result.status === "delivered" ? "DELIVERED" : "POLLING";
      const profit = realized(line.subtotal, result.amount, job.exchangeRate);
      patch = {
        externalOrderId: result.orderId, externalStatus: result.status, amount: result.amount,
        amountIdr: profit.actualCost, membershipDiscount: result.membershipDiscount ?? job.membershipDiscount,
        bulkDiscount: result.bulkDiscount ?? job.bulkDiscount, discountAmount: result.discountAmount ?? job.discountAmount,
        retryCount: 0, lastError: state === "REVIEW" ? "PROVIDER_FAILED" : null,
        nextRetryAt: new Date(now.getTime() + 60_000), deliveredAt: state === "DELIVERED" ? now : null,
      };
      if (state !== "REVIEW") await persistUnits(tx, job, result, now);
      if (state === "DELIVERED") {
        await tx.update(orderItems).set({ actualCost: profit.actualCost, profit: profit.grossProfit })
          .where(eq(orderItems.id, line.id));
      }
    }
    if (state === "DELIVERED" || state === "REVIEW") patch.nextRetryAt = null;
    await tx.update(jobs).set({ ...patch, claimToken: null, status: state }).where(eq(jobs.id, job.id));
    await tx.update(orderItems).set({ status: state }).where(eq(orderItems.id, line.id));
    const items = await tx.select({ status: orderItems.status }).from(orderItems).where(eq(orderItems.orderId, line.orderId));
    const status = items.some(i => i.status === "REVIEW") ? (claim.reference ? "MANUAL_REVIEW" : "REVIEW")
      : items.every(i => i.status === "DELIVERED") ? "COMPLETED" : claim.reference && items.some(i => i.status === "DELIVERED") ? "PARTIALLY_COMPLETED" : "PROCESSING";
    if (["PROCESSING","PARTIALLY_COMPLETED"].includes(parent.status) && status !== parent.status) {
      if (status === "COMPLETED") await notify(tx, parent.id, "COMPLETED");
      if (status === "MANUAL_REVIEW") {
        await notify(tx, parent.id, "ADMIN");
        await notify(tx, parent.id, "REVIEW");
      }
      await tx.update(orders).set({ status, completedAt: status === "COMPLETED" ? now : null }).where(eq(orders.id, parent.id));
      await tx.insert(statusHistory).values({ orderId: parent.id, previousStatus: parent.status, currentStatus: status });
    }
  });
}

// Phase one deliberately cannot route a paid mock order to a live supplier.
export async function workOnce(db: ShopDb, demo: DigitalProductProvider) {
  if (!demoEnabled()) throw new Error("DEMO_DISABLED");
  const claimed = await claim(db);
  if (!claimed) return false;
  const { job, code } = claimed;
  try {
    const [enabled] = await db.select({ id: providers.id }).from(providers).where(and(
      eq(providers.id, job.providerId), eq(providers.isActive, true), isNull(providers.deletedAt),
    ));
    if (code !== "demo" || !enabled) throw new ProviderError("DISABLED");
    if (!job.externalOrderId && job.status === "READY" && !job.retryCount) {
      const [mock] = claimed.reference ? await db.select().from(mockLedger).where(eq(mockLedger.reference, claimed.reference)) : [];
      const live = await demo.getProductById(job.externalProductId);
      if (mock?.scenario === "SUPPLIER_FAILURE" || live.inStock === false ||
          (live.stock != null && live.stock < job.quantity)) throw new ProviderError("HTTP", 409);
      const balance = await demo.getBalance();
      if (mock?.scenario === "INSUFFICIENT_BALANCE" || new Decimal(balance.balance).lt(new Decimal(live.price).times(job.quantity))) {
        throw new ProviderError("HTTP", 402);
      }
    }
    // Unknown POST outcome: replay the stored purchase with the same key. Once
    // an external ID is known, only GET is allowed. No provider failover.
    const result = job.externalOrderId ? await demo.getOrderStatus(job.externalOrderId)
      : await demo.createOrder({
        productId: job.externalProductId, quantity: job.quantity, idempotencyKey: job.idempotencyKey,
        requiresEmailActivation: job.deliveryType === "EMAIL", emails: readEmails(job),
      });
    await settle(db, claimed, orderDto.parse(result));
  } catch (error) {
    await settle(db, claimed, error instanceof ProviderError ? error : new ProviderError("INVALID"));
  }
  return true;
}

export async function purchaseForOwner(db: ShopDb, customerId: string, invoice: string) {
  const [order] = await db.select({
    invoiceNumber: orders.invoiceNumber, status: orders.status, paymentStatus: orders.paymentStatus,
    total: orders.grandTotal, currency: orders.currency, id: orders.id, createdAt: orders.createdAt,
    discount: orders.discount, subtotal: orders.subtotal,
  }).from(orders).where(and(eq(orders.customerId, customerId), eq(orders.invoiceNumber, invoice)));
  if (!order) return null;
  const items = await db.select({
    name: orderItems.productName, variant: orderItems.variantName, quantity: orderItems.quantity,
    subtotal: orderItems.subtotal, status: orderItems.status, jobId: jobs.id, key: jobs.idempotencyKey,
  }).from(orderItems).innerJoin(jobs, eq(orderItems.id, jobs.orderItemId))
    .where(eq(orderItems.orderId, order.id)).orderBy(orderItems.id);
  const lines = [];
  for (const { jobId, key, ...item } of items) {
    const units = ["PAID", "PARTIALLY_REFUNDED"].includes(order.paymentStatus) ? await db.select().from(deliveries)
      .where(eq(deliveries.providerOrderId, jobId)).orderBy(deliveries.unitIndex) : [];
    lines.push({ ...item, deliveries: units.map(d => unit.parse(unseal(d.payloadEncrypted, `${key}:${d.unitIndex}`))) });
  }
  return { ...order, lines };
}
