import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNull, lte, or, gte, ne } from "drizzle-orm";
import { z } from "zod";
import {
  exchangeRates, orderItems, orders, productProviders as links, providerOrders,
  providerProducts as supplies, providers, shopCategories, shopProducts, statusHistory, variants,
} from "../db/schema/shop.js";
import type { ShopDb } from "./database.js";
import { quote, rupiah, totalIdr } from "./pricing.js";
import { demoEnabled } from "./providers/index.js";
import { seal } from "./secrets.js";

export const lineDto = z.object({
  variantId: z.int().positive(), quantity: z.int().min(1).max(100),
  emails: z.array(z.email()).max(100).default([]), expectedPrice: rupiah,
});
export const checkoutDto = z.object({
  checkoutKey: z.uuid(), lines: z.array(lineDto).min(1).max(25),
}).refine(v => new Set(v.lines.map(l => l.variantId)).size === v.lines.length);

export async function offer(db: ShopDb, variantId: number, quantity: number, lock = false) {
  const query = db.select({
    link: links, supply: supplies, variant: variants, product: shopProducts, provider: providers,
  }).from(variants)
    .innerJoin(shopProducts, eq(variants.productId, shopProducts.id))
    .innerJoin(shopCategories, eq(shopProducts.categoryId, shopCategories.id))
    .innerJoin(links, eq(links.productVariantId, variants.id))
    .innerJoin(supplies, eq(links.providerProductId, supplies.id))
    .innerJoin(providers, eq(supplies.providerId, providers.id))
    .where(and(
      eq(variants.id, variantId), eq(supplies.inStock, true),
      ...[variants, shopProducts, shopCategories, links, supplies, providers]
        .flatMap(t => [eq(t.isActive, true), isNull(t.deletedAt)]),
      or(isNull(supplies.stock), gte(supplies.stock, quantity)),
      eq(supplies.currency, providers.currency),
      demoEnabled() ? eq(providers.code, "demo") : ne(providers.code, "demo"),
    )).orderBy(asc(links.priority), asc(providers.priority), asc(links.id)).limit(1);
  const [source] = await (lock ? query.for("share") : query);
  if (!source) throw new Error("UNAVAILABLE");
  const [fx] = await db.select().from(exchangeRates).where(and(
    eq(exchangeRates.baseCurrency, source.supply.currency), eq(exchangeRates.targetCurrency, "IDR"),
    lte(exchangeRates.effectiveAt, new Date()),
  )).orderBy(desc(exchangeRates.effectiveAt)).limit(1);
  if (!fx) throw new Error("RATE_REQUIRED");
  const price = quote(source.variant, source.supply.price, fx.rate, quantity);
  if (price.unitPrice === "0") throw new Error("UNAVAILABLE");
  return { ...source, ...price, rate: fx.rate };
}

export async function checkout(db: ShopDb, customer: { id: string; email: string }, data: z.input<typeof checkoutDto>, billing = false) {
  const { checkoutKey, lines } = checkoutDto.parse(data);
  return db.transaction(async tx => {
    const replay = async () => {
      const [old] = await tx.select({ invoiceNumber: orders.invoiceNumber }).from(orders)
        .where(and(eq(orders.checkoutKey, checkoutKey), eq(orders.customerId, customer.id)));
      return old;
    };
    const old = await replay();
    if (old) return old;
    const prepared = [];
    for (const line of lines) {
      const item = await offer(tx, line.variantId, line.quantity, true);
      if (item.unitPrice !== line.expectedPrice) throw new Error("PRICE_CHANGED");
      if (line.emails.length !== (item.supply.requiresEmailActivation ? line.quantity : 0)) {
        throw new Error("ACTIVATION_EMAILS_REQUIRED");
      }
      prepared.push({ ...item, ...line });
    }
    const subtotal = totalIdr(prepared.map(p => p.subtotal));
    const [order] = await tx.insert(orders).values({
      invoiceNumber: "PW-" + randomUUID(), customerId: customer.id, customerEmail: customer.email,
      status: billing ? "WAITING_PAYMENT" : "UNPAID", paymentStatus: billing ? "CREATED" : "UNPAID",
      checkoutKey, subtotal, grandTotal: subtotal, expiredAt: new Date(Date.now() + 30 * 60_000),
    }).onConflictDoNothing({ target: orders.checkoutKey }).returning();
    if (!order) {
      const result = await replay();
      if (!result) throw new Error("CHECKOUT_CONFLICT");
      return result;
    }
    await tx.insert(statusHistory).values({ orderId: order.id, currentStatus: order.status });
    for (const item of prepared) {
      const [line] = await tx.insert(orderItems).values({
        orderId: order.id, productVariantId: item.variantId, sku: item.variant.sku,
        productName: item.product.name, variantName: item.variant.name, quantity: item.quantity,
        unitPrice: item.unitPrice, subtotal: item.subtotal, estimatedCost: item.estimatedCost,
      }).returning();
      const idempotencyKey = randomUUID();
      await tx.insert(providerOrders).values({
        orderItemId: line.id, providerId: item.provider.id, productProviderId: item.link.id,
        productVariantId: item.variantId, providerProductId: item.supply.id, deliveryType: item.supply.deliveryType,
        externalProductId: item.supply.externalProductId, quantity: item.quantity,
        currency: item.supply.currency, unitCost: item.supply.price, exchangeRate: item.rate, idempotencyKey,
        activationEmailsEncrypted: item.emails.length ? seal(item.emails, idempotencyKey) : null,
      });
    }
    return { invoiceNumber: order.invoiceNumber };
  });
}
