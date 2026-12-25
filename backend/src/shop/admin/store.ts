import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { financialAudit, orders, orderItems, orderStatus, payments, providerOrders, refunds,
  statusHistory, shopProducts, variants, methods, exchangeRates, providers } from "../../db/schema/shop.js";
import type { ShopDb } from "../database.js";
import { isBlocked, offer } from "../checkout.js";
import { filesOf } from "../attachments.js";
import { readEmails } from "../fulfillment.js";
import { canReveal, type Actor } from "../permissions.js";
import { decimal } from "../pricing.js";

export const queryDto = z.object({ q: z.string().trim().max(120).default(""), status: z.enum(orderStatus.enumValues).optional(),
  offset: z.coerce.number().int().min(0).max(1000000).default(0) });
export async function orderList(db: ShopDb, input: z.infer<typeof queryDto>) {
  const word = "%" + input.q.replace(/[\\%_]/g, "\\$&") + "%";
  const rows = await db.select({ id: orders.id, invoice: orders.invoiceNumber, email: orders.customerEmail, status: orders.status,
    payment: orders.paymentStatus, at: orders.createdAt, total: orders.grandTotal,
    products: sql<string>`(select string_agg(i.product_name, ', ' order by i.id) from shop_order_items i where i.order_id = shop_orders.id)`,
    suppliers: sql<string | null>`(select string_agg(distinct s.name, ', ') from shop_order_items i join shop_provider_orders j on j.order_item_id = i.id
      join shop_providers s on s.id = j.provider_id where i.order_id = shop_orders.id)`,
    doublePaid: sql<boolean>`exists(select 1 from shop_payments p where p.order_id = shop_orders.id and p.review_reason = 'DUPLICATE_PAYMENT')`,
  }).from(orders).where(and(input.status === "MANUAL_REVIEW" ? or(inArray(orders.status, ["MANUAL_REVIEW","REVIEW"]),
    sql`exists(select 1 from shop_payments p where p.order_id = shop_orders.id and p.review_reason = 'DUPLICATE_PAYMENT')`) :
    input.status ? eq(orders.status, input.status) : undefined,
    input.q ? or(ilike(orders.invoiceNumber,word), ilike(orders.customerEmail,word)) : undefined))
    .orderBy(desc(orders.id)).limit(16).offset(input.offset);
  return { rows: rows.slice(0,15), more: rows.length > 15 };
}
export async function detail(db: ShopDb, orderId: number, actor?: Actor) {
  const [order] = await db.select({ invoice: orders.invoiceNumber, email: orders.customerEmail, status: orders.status,
    subtotal: orders.subtotal, discount: orders.discount, total: orders.grandTotal, payment: orders.paymentStatus,
    merchantFee: orders.paymentFee, customerFee: orders.customerFee, origin: orders.origin,
    correlationId: orders.correlationId, paidAt: orders.paidAt, completedAt: orders.completedAt }).from(orders).where(eq(orders.id,orderId));
  if (!order) throw Error("NOT_FOUND");
  const rows = await db.select({ id: orderItems.id, name: orderItems.productName, sku: orderItems.sku, qty: orderItems.quantity,
    estimated: orderItems.estimatedCost, actual: orderItems.actualCost, status: orderItems.status, reason: providerOrders.lastError,
    sealed: providerOrders.activationEmailsEncrypted, sealKey: providerOrders.idempotencyKey,
    product: providerOrders.externalProductId, unitCost: providerOrders.unitCost, currency: providerOrders.currency,
    jobId: providerOrders.id, rate: providerOrders.exchangeRate, charged: providerOrders.amount, manual: sql<boolean>`coalesce(${providerOrders.externalStatus} = 'manual', false)`,
    provider: providers.name, reference: providerOrders.externalOrderId, discountShare: orderItems.discountShare, feeShare: orderItems.feeShare, subtotal: orderItems.subtotal,
    snapshot: orderItems.pricingSnapshot, purchaseStartedAt: providerOrders.purchaseStartedAt, attempts: providerOrders.retryCount,
    units: sql<{ id: number; unit: number; status: string; deliveredAt: string | null }[]>`coalesce((select json_agg(json_build_object('id', d.id, 'unit', d.unit_index + 1, 'status', d.status, 'deliveredAt', d.delivered_at) order by d.unit_index)
      from shop_order_deliveries d where d.provider_order_id = shop_provider_orders.id), '[]'::json)`,
    refunded: sql<number>`coalesce((select sum(l.quantity) from shop_refund_lines l join shop_refunds r on r.id = l.refund_id where l.order_item_id = shop_order_items.id and r.status not in ('REJECTED','FAILED')), 0)::int` })
    .from(orderItems).innerJoin(providerOrders,eq(orderItems.id,providerOrders.orderItemId))
    .innerJoin(providers,eq(providers.id,providerOrders.providerId)).where(eq(orderItems.orderId,orderId));
  // Email aktivasi dibutuhkan saat admin membeli sendiri. Sesudah terkirim tidak ditampilkan lagi.
  const files = await filesOf(db, rows.map(r => r.jobId));
  const opens = { manual: !!actor && await canReveal(db, actor, true), supplier: !!actor && await canReveal(db, actor, false) };
  const lines = rows.map(({ sealed, sealKey, jobId, ...line }) => ({ ...line, canReveal: line.manual ? opens.manual : opens.supplier,
    files: files.filter(f => f.jobId === jobId).map(({ jobId: _, ...f }) => f),
    activationEmails: ["REVIEW", "WAITING"].includes(line.status) ? readEmails({ activationEmailsEncrypted: sealed, idempotencyKey: sealKey }) : [] }));
  const attempts = await db.select({ id: payments.id, method: payments.paymentMethod, total: payments.totalAmount,
    status: payments.status, reason: payments.reviewReason, accepted: payments.accepted, external: payments.externalPaymentId,
    at: payments.createdAt }).from(payments).where(eq(payments.orderId,orderId)).orderBy(desc(payments.id));
  const credits = await db.select({ id: refunds.id, paymentId: refunds.paymentId, amount: refunds.amount, reason: refunds.reason,
    status: refunds.status, reviewReason: refunds.reviewReason, requestedBy: refunds.requestedBy }).from(refunds).where(eq(refunds.orderId,orderId)).orderBy(desc(refunds.id));
  const history = await db.select({ at: statusHistory.createdAt, status: statusHistory.currentStatus, actor: statusHistory.actor, note: statusHistory.description })
    .from(statusHistory).where(eq(statusHistory.orderId,orderId)).orderBy(desc(statusHistory.id));
  return { order, lines, credits, history, attempts: attempts.map(p => {
    const reserved = credits.filter(r => r.paymentId === p.id && !["REJECTED","FAILED"].includes(r.status))
      .reduce((sum,r) => sum + BigInt(r.amount), BigInt(0));
    return { ...p, remaining: (BigInt(p.total ?? 0) - reserved).toString() };
  }) };
}

export async function inventory(db: ShopDb, q: string, offset: number) {
  const rows = await db.select({ id: variants.id, name: shopProducts.name, sku: variants.sku, variant: variants.name,
    active: variants.isActive, pricing: variants.pricingType, price: variants.sellingPrice }).from(variants)
    .innerJoin(shopProducts,eq(shopProducts.id,variants.productId))
    .where(and(isNull(variants.deletedAt), isNull(shopProducts.deletedAt),
      q ? or(ilike(shopProducts.name,"%"+q+"%"),ilike(variants.sku,"%"+q+"%")) : undefined))
    .orderBy(variants.id).offset(offset).limit(16);
  const items = [];
  for (const row of rows.slice(0,15)) {
    let source = null, blocked: string | null = null;
    try {
      const item = await offer(db,row.id,1);
      source = { price: item.unitPrice, stock: item.supply.stock, cost: item.estimatedCost, estimated: item.estimatedProfit,
        provider: item.provider.name, currency: item.provider.currency, unit: item.supply.price };
    } catch (e) {
      if (!isBlocked(e)) throw e;
      blocked = e.message;
    }
    items.push({ ...row, source, blocked });
  }
  return { rows: items, more: rows.length > 15 };
}
export const priceDto = z.strictObject({ active: z.boolean(), price: z.string().regex(/^[1-9]\d{0,19}$/).optional() });
export async function changeVariant(db: ShopDb, actor: string, id: number, data: z.infer<typeof priceDto>) {
  return db.transaction(async tx => {
    const [old] = await tx.select().from(variants).where(and(eq(variants.id,id),isNull(variants.deletedAt))).for("update");
    if (!old) throw Error("NOT_FOUND");
    if (data.price && old.pricingType !== "FIXED") throw Error("INVALID_STATE");
    await tx.update(variants).set({ isActive:data.active,sellingPrice:data.price }).where(eq(variants.id,id));
    await tx.insert(financialAudit).values({ actor, action:"VARIANT_UPDATE",entity:"variant:"+id,
      details:{ previous:old.sellingPrice,wasActive:old.isActive,...data } });
    return { id };
  });
}
export const rateDto = z.strictObject({ rate: decimal.refine(r => /[1-9]/.test(r)) });
export async function saveRate(db: ShopDb, actor: string, rate: string) {
  return db.transaction(async tx => {
    const [row] = await tx.insert(exchangeRates).values({ baseCurrency:"USDT",targetCurrency:"IDR",source:"admin",rate,effectiveAt:new Date() }).returning();
    await tx.insert(financialAudit).values({ actor,action:"SET_RATE",entity:"rate:"+row.id,details:{ rate } });
    return { id:row.id };
  });
}
export type AdminMethods = (typeof methods.$inferSelect)[];
