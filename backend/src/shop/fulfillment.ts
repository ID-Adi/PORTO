import Decimal from "decimal.js-light";
import { notify } from "./billing/notices.js";
import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, lte, ne, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  deliveries, financialAudit, mockLedger, orderItems, orders, payments, productProviders, providerOrders as jobs, providerProducts, providers,
  refundLines, refunds, shopProducts, statusHistory, variants,
} from "../db/schema/shop.js";
import { fileDto, filesOf, maxFiles, saveFiles } from "./attachments.js";
import type { ShopDb } from "./database.js";
import { guardEffect } from "./config.js";
import { postDeliveries, postPurchase } from "./journal.js";
import { exceeds, realized, toIdr } from "./pricing.js";
import { ProviderError, externalId, orderDto, type DigitalProductProvider, type SupplierOrder } from "./providers/contract.js";
import { demoEnabled } from "./providers/index.js";
import { seal, unseal } from "./secrets.js";
import { readSettings } from "./settings.js";

type Job = typeof jobs.$inferSelect;
const unit = z.object({
  deliveredKey: z.string().nullable(), activationEmail: z.email().nullable(),
  activationInstructions: z.array(z.json()), activationEta: z.string().nullable(),
});
export const readEmails = (job: Pick<Job, "activationEmailsEncrypted" | "idempotencyKey">) => job.activationEmailsEncrypted
  ? z.array(z.email()).parse(unseal(job.activationEmailsEncrypted, job.idempotencyKey)) : [];

async function claim(db: ShopDb) {
  return db.transaction(async tx => {
    const now = new Date();
    const [candidate] = await tx.select({ job: jobs, line: orderItems, code: providers.code, reference: payments.merchantReference, origin: orders.origin })
      .from(jobs).innerJoin(orderItems, eq(orderItems.id, jobs.orderItemId))
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .innerJoin(payments, eq(payments.orderId, orders.id))
      .innerJoin(providers, eq(providers.id, jobs.providerId))
      .where(and(
        inArray(orders.paymentStatus, ["PAID", "PARTIALLY_REFUNDED"]), inArray(orders.status, ["PROCESSING", "PARTIALLY_COMPLETED"]),
        eq(payments.accepted, true), inArray(payments.status, ["PAID", "PARTIALLY_REFUNDED"]),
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

// Kunci yang datang dipetakan ke unit yang belum terisi. Unit yang sudah terkirim tidak pernah ditimpa.
async function persistUnits(tx: ShopDb, job: Job, result: SupplierOrder, now: Date) {
  const done = result.status === "delivered";
  const keys = result.deliveredKeys?.length ? result.deliveredKeys : result.deliveredKey ? [result.deliveredKey] : [];
  const emails = readEmails(job);
  if (keys.length > job.quantity || new Set(keys).size !== keys.length || (done && !keys.length)) throw new ProviderError("INVALID");
  if (result.activation?.emails && emails.join("\n") !== result.activation.emails.join("\n")) throw new ProviderError("INVALID");
  const existing = await tx.select().from(deliveries).where(eq(deliveries.providerOrderId, job.id));
  const prior = Array.from({ length: job.quantity }, (_, i) => {
    const old = existing.find(d => d.unitIndex === i);
    return old ? unit.parse(unseal(old.payloadEncrypted, `${job.idempotencyKey}:${i}`)) : null;
  });
  const known = prior.flatMap(p => p?.deliveredKey ? [p.deliveredKey] : []);
  const fresh = keys.filter(k => !known.includes(k));
  if (known.length + fresh.length > job.quantity) throw new ProviderError("INVALID");
  if (!fresh.length && !known.length && !result.activation && !result.activationInstructions?.length) return 0;
  // Jumlah lengkap mengikuti urutan supplier. Aktivasi email memakai urutan email yang dikirim.
  const inOrder = keys.length === job.quantity && !known.length;
  for (let i = 0; i < job.quantity; i++) {
    const old = prior[i];
    if (old?.deliveredKey) continue;
    const deliveredKey = (inOrder ? keys[i] : fresh.shift()) ?? null;
    const payloadEncrypted = seal({
      deliveredKey, activationEmail: emails[i] ?? null,
      activationInstructions: result.activationInstructions?.length ? result.activationInstructions : old?.activationInstructions ?? [],
      activationEta: result.activation?.eta ?? old?.activationEta ?? null,
    }, `${job.idempotencyKey}:${i}`);
    const data = { payloadEncrypted, status: deliveredKey ? "DELIVERED" : done ? "REVIEW" : "POLLING", deliveredAt: deliveredKey ? now : null } as const;
    await tx.insert(deliveries).values({ providerOrderId: job.id, unitIndex: i, deliveryType: job.deliveryType, ...data })
      .onConflictDoUpdate({ target: [deliveries.providerOrderId, deliveries.unitIndex], set: data });
  }
  return new Set([...known, ...keys]).size;
}

/** Status order diturunkan dari seluruh item, tidak pernah diisi bebas. */
export async function refreshOrder(tx: ShopDb, parent: typeof orders.$inferSelect, now: Date, options: { legacy?: boolean; actor?: string; description?: string } = {}) {
  const items = await tx.select({ status: orderItems.status, units: sql<number>`(select count(*) from shop_order_deliveries d
    join shop_provider_orders p on p.id = d.provider_order_id where p.order_item_id = shop_order_items.id and d.status = 'DELIVERED')::int` })
    .from(orderItems).where(eq(orderItems.orderId, parent.id));
  // Pembayaran terlambat menahan item di WAITING. Order baru berjalan setelah semuanya diputuskan.
  if (items.some(i => i.status === "WAITING")) return parent.status;
  const some = items.some(i => i.status === "DELIVERED" || i.units > 0);
  const status = items.some(i => i.status === "REVIEW") ? (options.legacy ? "REVIEW" : "MANUAL_REVIEW")
    : items.every(i => i.status === "DELIVERED") ? "COMPLETED"
    : items.every(i => i.status === "DELIVERED" || i.status === "CANCELLED") ? (some ? "PARTIALLY_COMPLETED" : "FAILED")
    : some && !options.legacy ? "PARTIALLY_COMPLETED" : "PROCESSING";
  if (status === parent.status) return status;
  if (status === "COMPLETED") await notify(tx, parent.id, "COMPLETED");
  if (status === "MANUAL_REVIEW") {
    await notify(tx, parent.id, "ADMIN");
    await notify(tx, parent.id, "REVIEW");
  }
  await tx.update(orders).set({ status, completedAt: status === "COMPLETED" ? now : null }).where(eq(orders.id, parent.id));
  await tx.insert(statusHistory).values({ orderId: parent.id, previousStatus: parent.status, currentStatus: status,
    actor: options.actor, description: options.description });
  return status;
}

async function settle(db: ShopDb, claim: Claim, outcome: SupplierOrder | ProviderError, replaySafe: boolean) {
  const { job, line, claimToken } = claim;
  await db.transaction(async tx => {
    const [parent] = await tx.select().from(orders).where(eq(orders.id, line.orderId)).for("update");
    const [current] = await tx.select().from(jobs).where(eq(jobs.id, job.id)).for("update");
    if (current.claimToken !== claimToken || current.status !== "CLAIMED") {
      // Worker lama kembali sesudah lease berpindah. Hasilnya tidak dipakai, tetapi referensinya adalah bukti peninjauan.
      if (!(outcome instanceof ProviderError) && !current.externalOrderId && current.status === "REVIEW") {
        await tx.update(jobs).set({ externalOrderId: outcome.orderId, lastError: "LATE_RESULT" }).where(eq(jobs.id, job.id));
      }
      return;
    }
    const now = new Date();
    let state: Job["status"];
    let patch: Partial<Job> = {};
    if (outcome instanceof ProviderError) {
      const retryCount = job.retryCount + 1;
      const sent = Boolean(current.purchaseStartedAt && !current.externalOrderId);
      const uncertain = sent && !replaySafe && (outcome.ambiguous || outcome.code === "UNCERTAIN");
      state = !uncertain && outcome.retryable && retryCount <= 5 ? (job.externalOrderId ? "POLLING" : "READY") : "REVIEW";
      patch = { retryCount, lastError: uncertain ? "PURCHASE_UNCERTAIN" : outcome.message,
        // Penolakan pasti berarti pembelian belum terjadi. Intensi dihapus agar percobaan berikutnya sah.
        ...(sent && !outcome.ambiguous && outcome.code !== "UNCERTAIN" && { purchaseStartedAt: null }),
        nextRetryAt: new Date(now.getTime() + Math.max(outcome.waitMs, 5000 * 2 ** Math.min(retryCount, 8))) };
    } else {
      const result = outcome;
      if (result.product.id !== job.externalProductId || result.quantity !== job.quantity ||
          (job.externalOrderId && job.externalOrderId !== result.orderId)) throw new ProviderError("INVALID");
      const units = result.status === "failed" ? 0 : await persistUnits(tx, job, result, now);
      const partial = result.status === "delivered" && units < job.quantity;
      state = result.status === "failed" || partial ? "REVIEW" : units === job.quantity ? "DELIVERED" : "POLLING";
      // Supplier mendebit saat order diterima. Order gagal tidak diposting sampai mutasinya dibuktikan rekonsiliasi.
      const actualCost = result.status === "failed" ? null : await postPurchase(tx, job, parent, result.amount, now);
      const profit = realized(line.subtotal, actualCost ?? "0", "1", line.feeShare, line.discountShare);
      patch = {
        externalOrderId: result.orderId, externalStatus: result.status, amount: result.amount,
        amountIdr: actualCost, membershipDiscount: result.membershipDiscount ?? job.membershipDiscount,
        bulkDiscount: result.bulkDiscount ?? job.bulkDiscount, discountAmount: result.discountAmount ?? job.discountAmount,
        retryCount: 0, lastError: partial ? "PARTIAL_DELIVERY" : state === "REVIEW" ? "PROVIDER_FAILED" : null,
        nextRetryAt: new Date(now.getTime() + 60_000), deliveredAt: state === "DELIVERED" ? now : null,
      };
      if (actualCost !== null) await postDeliveries(tx, { ...job, ...patch }, line, parent, actualCost);
      if (state === "DELIVERED") {
        await tx.update(orderItems).set({ actualCost, profit: profit.grossProfit }).where(eq(orderItems.id, line.id));
      }
    }
    if (state === "DELIVERED" || state === "REVIEW") patch.nextRetryAt = null;
    await tx.update(jobs).set({ ...patch, claimToken: null, status: state }).where(eq(jobs.id, job.id));
    await tx.update(orderItems).set({ status: state }).where(eq(orderItems.id, line.id));
    if (["PROCESSING", "PARTIALLY_COMPLETED"].includes(parent.status)) await refreshOrder(tx, parent, now, { legacy: !claim.reference });
  });
}

/** Seluruh pemeriksaan yang masih boleh menahan pembelian. Tidak ada satu pun yang mengubah tagihan pembeli. */
async function beforePurchase(db: ShopDb, { job, line, code, origin, reference }: Claim, api: DigitalProductProvider) {
  try { guardEffect("purchase", origin, code === "demo" ? "mock" : "live"); }
  catch { throw new ProviderError("MODE"); }
  const [enabled] = await db.select({ id: providers.id }).from(providers).where(and(
    eq(providers.id, job.providerId), eq(providers.isActive, true), isNull(providers.deletedAt)));
  if (!enabled) throw new ProviderError("DISABLED");
  const [mapping] = await db.select({ id: productProviders.id }).from(productProviders)
    .innerJoin(providerProducts, eq(providerProducts.id, productProviders.providerProductId))
    .where(and(eq(productProviders.id, job.productProviderId), eq(productProviders.isActive, true), isNull(productProviders.deletedAt),
      eq(providerProducts.externalProductId, job.externalProductId), eq(providerProducts.providerId, job.providerId), isNull(providerProducts.deletedAt)));
  if (!mapping) throw new ProviderError("MAPPING");
  const [mock] = reference ? await db.select().from(mockLedger).where(eq(mockLedger.reference, reference)) : [];
  const live = await api.getProductById(job.externalProductId);
  if (mock?.scenario === "SUPPLIER_FAILURE" || live.inStock === false || (live.stock != null && live.stock < job.quantity)) throw new ProviderError("HTTP", 409);
  const { settings } = await readSettings(db);
  const allowed = line.pricingSnapshot?.override === 1;
  if (!allowed && exceeds(job.unitCost, live.price, settings.maximumCostIncrease)) throw new ProviderError("PRICE");
  const cost = toIdr(new Decimal(live.price).times(job.quantity).toFixed(), job.exchangeRate);
  if (!allowed && BigInt(line.subtotal) - BigInt(line.discountShare) - BigInt(line.feeShare) < BigInt(cost)) throw new ProviderError("MARGIN");
  const balance = await api.getBalance();
  if (mock?.scenario === "INSUFFICIENT_BALANCE" || new Decimal(balance.balance).lt(new Decimal(live.price).times(job.quantity))) throw new ProviderError("HTTP", 402);
}

// Fase ini hanya mengenal supplier demo. Pesanan mock tidak bisa mencapai supplier live.
export async function workOnce(db: ShopDb, api: DigitalProductProvider) {
  if (!demoEnabled()) throw new Error("DEMO_DISABLED");
  const claimed = await claim(db);
  if (!claimed) return false;
  const { job, claimToken } = claimed;
  try {
    // Crash sesudah intensi disimpan. Tanpa jaminan replay, hasilnya harus ditinjau.
    if (!job.externalOrderId && job.purchaseStartedAt && !api.replaySafe) throw new ProviderError("UNCERTAIN");
    let result: SupplierOrder;
    if (job.externalOrderId) result = await api.getOrderStatus(job.externalOrderId);
    else {
      if (!job.purchaseStartedAt) await beforePurchase(db, claimed, api);
      const purchase = { productId: job.externalProductId, quantity: job.quantity, idempotencyKey: job.idempotencyKey,
        requiresEmailActivation: job.deliveryType === "EMAIL", emails: readEmails(job) };
      const payloadHash = createHash("sha256").update(JSON.stringify(purchase)).digest("hex");
      if (job.payloadHash && job.payloadHash !== payloadHash) throw new ProviderError("UNCERTAIN");
      const [intent] = await db.update(jobs).set({ purchaseStartedAt: job.purchaseStartedAt ?? new Date(), payloadHash })
        .where(and(eq(jobs.id, job.id), eq(jobs.claimToken, claimToken), eq(jobs.status, "CLAIMED"))).returning({ id: jobs.id });
      if (!intent) return true;
      result = await api.createOrder(purchase);
    }
    await settle(db, claimed, orderDto.parse(result), api.replaySafe);
  } catch (error) {
    await settle(db, claimed, error instanceof ProviderError ? error : new ProviderError("INVALID"), api.replaySafe);
  }
  return true;
}

export const reviewDto = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("ATTACH"), externalOrderId: externalId.optional(), reason: z.string().trim().min(5).max(300) }),
  z.strictObject({ action: z.literal("RETRY"), confirmedNotPurchased: z.boolean().default(false), reason: z.string().trim().min(5).max(300) }),
  z.strictObject({ action: z.literal("CLOSE"), reason: z.string().trim().min(5).max(300) }),
  // Isi per unit, urut. cost adalah total yang didebit supplier dalam mata uang supplier.
  z.strictObject({ action: z.literal("DELIVER"), externalOrderId: externalId.optional(),
    keys: z.array(z.string().trim().min(1).max(8000)).min(1).max(100).refine(k => new Set(k).size === k.length),
    // Koma desimal diterima karena panel berbahasa Indonesia. "0,17" sama dengan "0.17".
    cost: z.string().trim().regex(/^\d{1,12}([.,]\d{1,10})?$/).transform(v => v.replace(",", ".")).refine(v => new Decimal(v).gt(0)),
    files: z.array(fileDto).max(maxFiles).default([]),
    reason: z.string().trim().min(5).max(300).default("Dikirim manual") }),
]);
/**
 * Resolusi per item. ATTACH hanya membaca order supplier yang sudah ada, RETRY hanya untuk unit yang terbukti belum dibeli,
 * CLOSE menghentikan pengiriman sisa unit sehingga hanya refund yang tersisa.
 * DELIVER hanya untuk pesanan asli: admin membeli sendiri di supplier, lalu mengisi hasilnya.
 */
export async function resolveReview(db: ShopDb, actor: string, itemId: number, input: z.input<typeof reviewDto>) {
  const data = reviewDto.parse(input);
  return db.transaction(async tx => {
    const [found] = await tx.select({ orderId: orderItems.orderId }).from(orderItems).where(eq(orderItems.id, itemId));
    if (!found) throw Error("NOT_FOUND");
    const [order] = await tx.select().from(orders).where(eq(orders.id, found.orderId)).for("update");
    const [job] = await tx.select().from(jobs).where(eq(jobs.orderItemId, itemId)).for("update");
    if (order.status !== "MANUAL_REVIEW" || !["REVIEW", "WAITING", "READY"].includes(job.status)) throw Error("INVALID_STATE");
    // Worker live belum ada. RETRY dan ATTACH akan menggantung karena tidak ada yang memprosesnya.
    if (data.action !== "CLOSE" && (order.origin === "LIVE") !== (data.action === "DELIVER")) throw Error("CAPABILITY_UNAVAILABLE");
    const [refunded] = await tx.select({ id: refundLines.id }).from(refundLines).innerJoin(refunds, eq(refunds.id, refundLines.refundId))
      .where(and(eq(refundLines.orderItemId, itemId), notInArray(refunds.status, ["REJECTED", "FAILED"]))).limit(1);
    if (refunded && data.action !== "CLOSE") throw Error("REFUND_EXISTS");
    const now = new Date();
    let status: Job["status"];
    let patch: Partial<Job>;
    if (data.action === "ATTACH") {
      const externalOrderId = job.externalOrderId ?? data.externalOrderId;
      if (!externalOrderId || (data.externalOrderId && data.externalOrderId !== externalOrderId)) throw Error("REFERENCE_REQUIRED");
      const [used] = await tx.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.providerId, job.providerId), eq(jobs.externalOrderId, externalOrderId), ne(jobs.id, job.id)));
      if (used) throw Error("REFERENCE_USED");
      status = "POLLING";
      patch = { externalOrderId };
    } else if (data.action === "DELIVER") {
      if (data.keys.length !== job.quantity) throw Error("UNIT_COUNT");
      if (data.externalOrderId) {
        const [used] = await tx.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.providerId, job.providerId), eq(jobs.externalOrderId, data.externalOrderId), ne(jobs.id, job.id)));
        if (used) throw Error("REFERENCE_USED");
      }
      const [line] = await tx.select().from(orderItems).where(eq(orderItems.id, itemId));
      await persistUnits(tx, job, { orderId: data.externalOrderId ?? "manual", status: "delivered", product: { id: job.externalProductId, name: line.productName },
        quantity: job.quantity, amount: data.cost, deliveredKey: null, deliveredKeys: data.keys }, now);
      await saveFiles(tx, job, data.files);
      const actualCost = await postPurchase(tx, job, order, data.cost, now);
      await postDeliveries(tx, job, line, order, actualCost);
      await tx.update(orderItems).set({ actualCost, profit: realized(line.subtotal, actualCost, "1", line.feeShare, line.discountShare).grossProfit }).where(eq(orderItems.id, itemId));
      status = "DELIVERED";
      patch = { externalOrderId: data.externalOrderId ?? null, externalStatus: "manual", amount: data.cost, amountIdr: actualCost, purchaseStartedAt: now, deliveredAt: now };
    } else if (data.action === "RETRY") {
      if (job.externalOrderId) throw Error("ALREADY_PURCHASED");
      if (job.purchaseStartedAt && !data.confirmedNotPurchased) throw Error("CONFIRMATION_REQUIRED");
      status = "READY";
      patch = { purchaseStartedAt: null };
    } else {
      status = "CANCELLED";
      patch = {};
    }
    await tx.update(jobs).set({ ...patch, status, retryCount: 0, claimToken: null, lastError: null,
      nextRetryAt: status === "CANCELLED" || status === "DELIVERED" ? null : now }).where(eq(jobs.id, job.id));
    await tx.update(orderItems).set({ status }).where(eq(orderItems.id, itemId));
    if (status === "CANCELLED") await tx.update(deliveries).set({ status: "CANCELLED" })
      .where(and(eq(deliveries.providerOrderId, job.id), ne(deliveries.status, "DELIVERED")));
    await tx.insert(financialAudit).values({ actor, action: "REVIEW_" + data.action, entity: "order_item:" + itemId,
      details: { reason: data.reason, previous: job.status, error: job.lastError } });
    return { status: await refreshOrder(tx, order, now, { actor, description: data.reason }) };
  });
}

const mask = (value: string | null) => value ? "•••• " + (value.length > 8 ? value.slice(-4) : "") : null;
export async function purchaseForOwner(db: ShopDb, customerId: string, invoice: string) {
  const [order] = await db.select({
    invoiceNumber: orders.invoiceNumber, status: orders.status, paymentStatus: orders.paymentStatus,
    total: orders.grandTotal, currency: orders.currency, id: orders.id, createdAt: orders.createdAt,
    discount: orders.discount, subtotal: orders.subtotal, customerFee: orders.customerFee,
  }).from(orders).where(and(eq(orders.customerId, customerId), eq(orders.invoiceNumber, invoice)));
  if (!order) return null;
  const items = await db.select({
    id: orderItems.id, name: orderItems.productName, variant: orderItems.variantName, quantity: orderItems.quantity,
    subtotal: orderItems.subtotal, status: orderItems.status, jobId: jobs.id, key: jobs.idempotencyKey,
    guide: shopProducts.guide, terms: shopProducts.termsAndConditions, slug: shopProducts.slug,
    refunded: sql<number>`coalesce((select sum(l.quantity) from shop_refund_lines l join shop_refunds r on r.id = l.refund_id
      where l.order_item_id = shop_order_items.id and r.status = 'COMPLETED'), 0)::int`,
  }).from(orderItems).innerJoin(jobs, eq(orderItems.id, jobs.orderItemId))
    .innerJoin(variants, eq(variants.id, orderItems.productVariantId)).innerJoin(shopProducts, eq(shopProducts.id, variants.productId))
    .where(eq(orderItems.orderId, order.id)).orderBy(orderItems.id);
  const files = await filesOf(db, items.map(i => i.jobId));
  const lines = [];
  for (const { jobId, key, ...item } of items) {
    const units = await db.select().from(deliveries).where(eq(deliveries.providerOrderId, jobId)).orderBy(deliveries.unitIndex);
    // Kunci tidak ikut di respons detail. Hanya aksi reveal yang membukanya.
    lines.push({ ...item, files: files.filter(f => f.jobId === jobId).map(({ jobId: _, ...f }) => f), delivered: units.filter(d => d.status === "DELIVERED").length, deliveries: units.map(d => {
      const data = unit.parse(unseal(d.payloadEncrypted, `${key}:${d.unitIndex}`));
      return { id: d.id, unit: d.unitIndex + 1, status: d.status, type: d.deliveryType, deliveredAt: d.deliveredAt,
        maskedKey: mask(data.deliveredKey), activationEmail: data.activationEmail, activationEta: data.activationEta,
        hasInstructions: data.activationInstructions.length > 0 };
    }) });
  }
  const timeline = await db.select({ status: statusHistory.currentStatus, at: statusHistory.createdAt }).from(statusHistory)
    .where(eq(statusHistory.orderId, order.id)).orderBy(statusHistory.id);
  return { ...order, lines, timeline };
}

/** Pengiriman yang isinya ditulis admin sendiri, bukan datang dari supplier. */
export async function isManual(db: ShopDb, deliveryId: number) {
  const [row] = await db.select({ status: jobs.externalStatus }).from(deliveries).innerJoin(jobs, eq(jobs.id, deliveries.providerOrderId)).where(eq(deliveries.id, deliveryId));
  return row?.status === "manual";
}

/** Pemilik membuka miliknya selama hak bayar masih ada. Untuk staf, izin dan alasannya diperiksa di rute. */
export async function revealDelivery(db: ShopDb, actor: { id: string }, deliveryId: number, access: { reason: string } | "owner") {
  const [row] = await db.select({ d: deliveries, key: jobs.idempotencyKey, itemId: orderItems.id, order: { customerId: orders.customerId, paymentStatus: orders.paymentStatus } })
    .from(deliveries).innerJoin(jobs, eq(jobs.id, deliveries.providerOrderId)).innerJoin(orderItems, eq(orderItems.id, jobs.orderItemId))
    .innerJoin(orders, eq(orders.id, orderItems.orderId)).where(eq(deliveries.id, deliveryId));
  if (!row || (access === "owner" && row.order.customerId !== actor.id)) throw Error("NOT_FOUND");
  if (access === "owner" && !["PAID", "PARTIALLY_REFUNDED"].includes(row.order.paymentStatus)) throw Error("INVALID_STATE");
  const payload = unit.parse(unseal(row.d.payloadEncrypted, `${row.key}:${row.d.unitIndex}`));
  await db.insert(financialAudit).values({ actor: actor.id, action: "DELIVERY_REVEAL", entity: "delivery:" + deliveryId,
    details: access === "owner" ? { by: "owner" } : { by: "staff", reason: access.reason } });
  return payload;
}
