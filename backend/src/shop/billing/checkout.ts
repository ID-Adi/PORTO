import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { gateways, methods, orderItems, orders, quotes, payments, paymentHistory, statusHistory, user } from "../../db/schema/index.js";
import { checkout, offer } from "../checkout.js";
import type { ShopDb } from "../database.js";
import { allocate, totalIdr } from "../pricing.js";
import { verifyLive } from "../live.js";
import { readSettings } from "../settings.js";
import { demoEnabled } from "../providers/index.js";
import { gateway, gatewayAvailable, guardGateway, type Payment } from "./gateway.js";
import { notify } from "./notices.js";

const id = z.int().positive();
export const previewDto = z.strictObject({
  lines: z.array(z.strictObject({
    productVariantId: id, quantity: id.max(100), activationEmails: z.array(z.email()).max(100).default([]),
  })).min(1).max(25),
  paymentMethodId: id, voucherCode: z.string().trim().toUpperCase().max(32).optional(),
});
export const createDto = previewDto.extend({ idempotencyKey: z.uuid(), quoteId: z.uuid().optional() });
export const retryDto = createDto.pick({ idempotencyKey: true, paymentMethodId: true });
type Customer = { id: string; email: string };
type Order = typeof orders.$inferSelect;

async function methodFor(db: ShopDb, id: number) {
  const [selected] = await db.select({ method: methods, provider: gateways }).from(methods)
    .innerJoin(gateways, eq(gateways.id, methods.paymentGatewayId))
    .where(and(eq(methods.id, id), eq(gateways.isActive, true), eq(methods.isActive, true)));
  if (!selected || !gatewayAvailable(selected.provider.code, selected.provider.isSandbox)) throw Error("METHOD_UNAVAILABLE");
  const adapter = gateway(db, selected.provider.code);
  if (!(await adapter.getPaymentMethods()).includes(selected.method.code)) throw Error("METHOD_UNAVAILABLE");
  return { ...selected, adapter };
}

export async function preview(db: ShopDb, input: z.input<typeof previewDto>, lock = false) {
  const data = previewDto.parse(input);
  if (new Set(data.lines.map(l => l.productVariantId)).size !== data.lines.length) throw Error("DUPLICATE_LINE");
  const { method, adapter } = await methodFor(db, data.paymentMethodId);
  const rules = await readSettings(db);
  const lines = [];
  let cost = BigInt(0), override = false;
  const units = new Map<number, number>();
  for (const line of data.lines) {
    const item = await offer(db, line.productVariantId, line.quantity, lock, rules);
    cost += BigInt(item.estimatedCost);
    override ||= item.override;
    const count = (units.get(item.supply.id) ?? 0) + line.quantity;
    if (item.supply.stock !== null && count > item.supply.stock) throw Error("UNAVAILABLE");
    units.set(item.supply.id, count);
    if (line.activationEmails.length !== (item.supply.requiresEmailActivation ? line.quantity : 0)) throw Error("ACTIVATION_EMAILS_REQUIRED");
    lines.push({ productVariantId: line.productVariantId, name: item.product.name, variant: item.variant.name,
      quantity: line.quantity, unitPrice: item.unitPrice, subtotal: item.subtotal });
  }
  const subtotal = totalIdr(lines.map(l => l.subtotal));
  if (data.voucherCode && (!demoEnabled() || data.voucherCode !== "PAWA10" || BigInt(subtotal) < BigInt(50000))) throw Error("INVALID_VOUCHER");
  const discount = data.voucherCode ? "10000" : "0";
  const fee = adapter.calculateFee(subtotal, discount, method);
  const { customerFee, totalAmount } = fee;
  // Voucher dan biaya merchant diperiksa pada tagihan utuh. Keduanya belum terlihat di harga per varian.
  if (!override && BigInt(fee.netAmount) < cost) throw Error("MARGIN_BLOCKED");
  return { lines, subtotal, discount, customerFee, totalAmount };
}

const digest = (data: object) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
/** Quote mengikat pembeli, isi keranjang dan total. Harga dihitung ulang saat konfirmasi, bukan dipercaya dari quote. */
export async function createQuote(db: ShopDb, customer: Customer, input: z.input<typeof previewDto>) {
  const data = previewDto.parse(input);
  const bill = await preview(db, data);
  const { version, settings } = await readSettings(db);
  const expiresAt = new Date(Date.now() + settings.quoteMinutes * 60000);
  const [row] = await db.insert(quotes).values({ id: randomUUID(), customerId: customer.id, inputHash: digest(data), totalAmount: bill.totalAmount,
    settingsVersion: version, detail: bill, expiresAt }).returning();
  return { ...bill, quoteId: row.id, expiresAt };
}

async function reserve(tx: ShopDb, order: Order, methodId: number, key: string, discount: string) {
  const { method, provider, adapter } = await methodFor(tx, methodId);
  const cost = adapter.calculateFee(order.subtotal, discount, method);
  const expiredAt = new Date(Date.now() + method.expirationMinutes * 60000);
  const { feeBearer, feeFlat, feePercentage, feeType } = method;
  const [payment] = await tx.insert(payments).values({
    orderId: order.id, paymentGateway: provider.code, paymentGatewayId: provider.id, paymentMethodId: method.id,
    paymentMethod: method.code, merchantReference: randomUUID(), idempotencyKey: key, ...cost, expiredAt,
    feeSnapshot: { feeBearer, feeFlat, feePercentage, feeType }, status: "CREATED", nextCheckAt: new Date(),
  }).returning();
  await tx.update(orders).set({ status: "WAITING_PAYMENT", paymentStatus: "CREATED", expiredAt,
    customerFee: cost.customerFee, paymentFee: cost.merchantFee, grandTotal: cost.totalAmount, discount })
    .where(eq(orders.id, order.id));
  const items = await tx.select({ id: orderItems.id, subtotal: orderItems.subtotal }).from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(orderItems.id);
  const weights = items.map(i => i.subtotal);
  const discounts = allocate(discount, weights), fees = allocate(cost.merchantFee, weights);
  for (const [i, item] of items.entries()) {
    await tx.update(orderItems).set({ discountShare: discounts[i], feeShare: fees[i] }).where(eq(orderItems.id, item.id));
  }
  if (order.status !== "WAITING_PAYMENT") await tx.insert(statusHistory).values({
    orderId: order.id, previousStatus: order.status, currentStatus: "WAITING_PAYMENT",
  });
  await tx.insert(paymentHistory).values({ paymentId: payment.id, currentStatus: "CREATED", source: "checkout" });
  return payment;
}

// Recover a crash between reservation and upstream creation by replaying the same merchant reference.
export async function initialize(db: ShopDb, p: Payment) {
  if (p.status !== "CREATED") return p;
  const [source] = await db.select({ origin: orders.origin }).from(orders).where(eq(orders.id, p.orderId));
  guardGateway("payment", source.origin, p.paymentGateway);
  const { surcharge = "0", ...result } = await gateway(db, p.paymentGateway).createPayment(p);
  // Total pesanan harus sama dengan yang benar-benar dibayar pembeli.
  const plus = (value: string) => (BigInt(value) + BigInt(surcharge)).toString();
  const bill = { customerFee: plus(p.customerFee), fee: plus(p.fee), totalAmount: plus(p.totalAmount!) };
  return db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, p.orderId)).for("update");
    const [opened] = await tx.update(payments).set({ ...result, ...bill, status: "PENDING", externalStatus: "PENDING",
      nextCheckAt: new Date(Math.min(Date.now() + 60000, p.expiredAt!.getTime())) })
      .where(and(eq(payments.id, p.id), eq(payments.status, "CREATED"))).returning();
    if (!opened) return (await tx.select().from(payments).where(eq(payments.id, p.id)))[0];
    if (!order.paidAt && order.status === "WAITING_PAYMENT") {
      await tx.update(orders).set({ paymentStatus: "PENDING", customerFee: bill.customerFee, grandTotal: bill.totalAmount }).where(eq(orders.id, p.orderId));
      await notify(tx, p.orderId, "INVOICE", p.id);
    }
    await tx.insert(paymentHistory).values({ paymentId: p.id, currentStatus: "PENDING", previousStatus: "CREATED", source: "gateway" });
    return opened;
  });
}

export async function createInvoice(db: ShopDb, customer: Customer, input: z.input<typeof createDto>, expectedPrices?: string[], transport: typeof fetch = fetch) {
  const { idempotencyKey, quoteId, ...data } = createDto.parse(input);
  // Di luar transaksi supaya panggilan jaringan tidak menahan kunci. Permintaan ulang untuk invoice yang sudah ada tidak perlu dicek lagi.
  const [known] = await db.select({ id: orders.id }).from(orders).where(eq(orders.checkoutKey, idempotencyKey));
  if (!known) await verifyLive(db, data.lines.map(l => l.productVariantId), transport);
  const checkoutHash = digest(data);
  const attempt = await db.transaction(async tx => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, customer.id)).for("update");
    const [prior] = await tx.select().from(orders).where(eq(orders.checkoutKey, idempotencyKey));
    if (prior) {
      if (prior.customerId !== customer.id || prior.checkoutHash !== checkoutHash) throw Error("KEY_CONFLICT");
      return (await tx.select().from(payments).where(eq(payments.idempotencyKey, idempotencyKey)))[0];
    }
    const bill = await preview(tx, data, true);
    if (quoteId) {
      const [saved] = await tx.select().from(quotes).where(and(eq(quotes.id, quoteId), eq(quotes.customerId, customer.id))).for("update");
      if (!saved || saved.inputHash !== checkoutHash || saved.consumedAt) throw Error("QUOTE_INVALID");
      if (saved.expiresAt <= new Date()) throw Error("QUOTE_EXPIRED");
      if (saved.totalAmount !== bill.totalAmount) throw Error("PRICE_CHANGED");
      await tx.update(quotes).set({ consumedAt: new Date() }).where(eq(quotes.id, quoteId));
    }
    if (expectedPrices && bill.lines.some((line, i) => line.unitPrice !== expectedPrices[i])) throw Error("PRICE_CHANGED");
    const saved = await checkout(tx, customer, { checkoutKey: idempotencyKey,
      lines: bill.lines.map((l, i) => ({ variantId: l.productVariantId, quantity: l.quantity,
        expectedPrice: l.unitPrice, emails: data.lines[i].activationEmails })) }, true);
    const [order] = await tx.update(orders).set({ checkoutHash, voucherCode: data.voucherCode, quoteId: quoteId ?? null })
      .where(eq(orders.invoiceNumber, saved.invoiceNumber)).returning();
    return reserve(tx, order, data.paymentMethodId, idempotencyKey, bill.discount);
  });
  return initialize(db, attempt);
}

export async function retryPayment(db: ShopDb, owner: string, orderId: number, input: z.infer<typeof retryDto>) {
  const { idempotencyKey, paymentMethodId } = retryDto.parse(input);
  const p = await db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.customerId, owner))).for("update");
    if (!order) throw Error("NOT_FOUND");
    const [old] = await tx.select().from(payments).where(eq(payments.idempotencyKey, idempotencyKey));
    if (old) {
      if (old.orderId !== orderId || old.paymentMethodId !== paymentMethodId) throw Error("KEY_CONFLICT");
      return old;
    }
    const [last] = await tx.select().from(payments).where(eq(payments.orderId, orderId)).orderBy(desc(payments.id)).limit(1);
    if (!last || order.paidAt || !["FAILED","EXPIRED"].includes(order.status) || !["FAILED","EXPIRED"].includes(last.status)) {
      throw Error("INVALID_STATE");
    }
    return reserve(tx, order, paymentMethodId, idempotencyKey, order.discount);
  });
  return initialize(db, p);
}
