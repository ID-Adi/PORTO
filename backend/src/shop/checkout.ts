import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNull, lte, or, gte, ne, type SQL } from "drizzle-orm";
import { z } from "zod";
import {
  exchangeRates, orderItems, orders, productProviders as links, providerOrders,
  providerProducts as supplies, providers, shopCategories, shopProducts, statusHistory, variants,
} from "../db/schema/shop.js";
import { shopConfig } from "./config.js";
import type { ShopDb } from "./database.js";
import { exceeds, limitsFor, price, protection, quote, rupiah, totalIdr } from "./pricing.js";
import { demoEnabled } from "./providers/index.js";
import { seal } from "./secrets.js";
import { readSettings, type Settings } from "./settings.js";

export const lineDto = z.object({
  variantId: z.int().positive(), quantity: z.int().min(1).max(100),
  emails: z.array(z.email()).max(100).default([]), expectedPrice: rupiah,
});
export const checkoutDto = z.object({
  checkoutKey: z.uuid(), lines: z.array(lineDto).min(1).max(25),
}).refine(v => new Set(v.lines.map(l => l.variantId)).size === v.lines.length);

// Alasan sebuah varian tidak bisa dijual. Pembeli hanya melihat "tidak tersedia", admin melihat alasannya.
export const blockers = ["UNAVAILABLE", "RATE_REQUIRED", "RATE_STALE", "MARGIN_BLOCKED", "COST_REVIEW"];
export const isBlocked = (error: unknown): error is Error => error instanceof Error && blockers.includes(error.message);

/** Kurs berlaku terbaru. Kurs masa depan diabaikan, kurs lewat umur ditolak dan tidak diganti nilai lain. */
export async function currentRate(db: ShopDb, currency: string, settings: Settings) {
  const now = Date.now();
  const [fx] = await db.select().from(exchangeRates).where(and(
    eq(exchangeRates.baseCurrency, currency), eq(exchangeRates.targetCurrency, "IDR"), lte(exchangeRates.effectiveAt, new Date(now)),
  )).orderBy(desc(exchangeRates.effectiveAt), desc(exchangeRates.id)).limit(1);
  if (!fx) throw new Error("RATE_REQUIRED");
  if (now - fx.effectiveAt.getTime() > settings.rateMaxAgeHours * 3600_000) throw new Error("RATE_STALE");
  return fx;
}

type Rules = Awaited<ReturnType<typeof readSettings>>;
const sourceFields = { link: links, supply: supplies, variant: variants, product: shopProducts, provider: providers, category: shopCategories };
export type Source = { [K in keyof typeof sourceFields]: (typeof sourceFields)[K]["$inferSelect"] };
type Gate = typeof variants | typeof shopProducts | typeof shopCategories | typeof links | typeof supplies | typeof providers;
const supplyGates: Gate[] = [variants, links, supplies, providers];
/** Pemetaan yang boleh dijual di lingkungan ini. Stok diperiksa terpisah agar produk habis tetap bisa ditampilkan. */
export const sellable = (db: ShopDb, ...where: (SQL | undefined)[]) => mapped(db, [...supplyGates, shopProducts, shopCategories], where);
function mapped(db: ShopDb, gates: Gate[], where: (SQL | undefined)[]) {
  return db.select(sourceFields).from(variants)
    .innerJoin(shopProducts, eq(variants.productId, shopProducts.id))
    .innerJoin(shopCategories, eq(shopProducts.categoryId, shopCategories.id))
    .innerJoin(links, eq(links.productVariantId, variants.id))
    .innerJoin(supplies, eq(links.providerProductId, supplies.id))
    .innerJoin(providers, eq(supplies.providerId, providers.id))
    .where(and(...where,
      ...gates.flatMap(t => [eq(t.isActive, true), isNull(t.deletedAt)]),
      eq(supplies.currency, providers.currency),
      demoEnabled() ? eq(providers.code, "demo") : ne(providers.code, "demo"),
    )).orderBy(asc(links.priority), asc(providers.priority), asc(links.id));
}
type Rate = typeof exchangeRates.$inferSelect;
/** Harga dan proteksi untuk satu sumber. Melempar alasan bila tidak boleh dijual. */
export function evaluate(source: Source, fx: Rate, quantity: number, rules: Rules) {
  const { settings } = rules;
  const costs = { roundingStep: settings.roundingStep, rateBuffer: settings.rateBuffer };
  const bill = quote(source.variant, source.supply.price, fx.rate, quantity, costs);
  if (bill.unitPrice === "0") throw new Error("UNAVAILABLE");
  const unit = price(source.variant, source.supply.price, fx.rate, costs);
  const limits = limitsFor(settings, source.category, source.product);
  const override = Boolean(source.variant.overrideUntil && source.variant.overrideUntil > new Date());
  if (protection(unit.netPrice, unit.grossProfit, limits) !== "OK" && !override) throw new Error("MARGIN_BLOCKED");
  const approved = source.link.approvedCost;
  if (approved !== null && !override && exceeds(approved, source.supply.price, settings.maximumCostIncrease)) throw new Error("COST_REVIEW");
  return { ...source, ...bill, rate: fx.rate, rateId: fx.id, unit, limits, override, settings, settingsVersion: rules.version };
}

const inStock = (variantId: number, quantity: number) => [eq(variants.id, variantId), eq(supplies.inStock, true), or(isNull(supplies.stock), gte(supplies.stock, quantity))];
export async function offer(db: ShopDb, variantId: number, quantity: number, lock = false, known?: Rules) {
  const rules = known ?? await readSettings(db);
  const query = sellable(db, ...inStock(variantId, quantity)).limit(1);
  const [source] = await (lock ? query.for("share") : query);
  if (!source) throw new Error("UNAVAILABLE");
  return evaluate(source, await currentRate(db, source.supply.currency, rules.settings), quantity, rules);
}

/** Harga draf untuk admin. Kalkulasi sama dengan checkout, tetapi produk dan kategori belum harus tayang. Tidak dipakai untuk menjual. */
export async function draftOffer(db: ShopDb, variantId: number) {
  const rules = await readSettings(db);
  const [source] = await mapped(db, supplyGates, inStock(variantId, 1)).limit(1);
  if (!source) throw new Error("UNAVAILABLE");
  return evaluate(source, await currentRate(db, source.supply.currency, rules.settings), 1, rules);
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
    const rules = await readSettings(tx);
    const prepared = [];
    for (const line of lines) {
      const item = await offer(tx, line.variantId, line.quantity, true, rules);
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
      origin: shopConfig().origin, correlationId: randomUUID(),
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
        // Cukup untuk menghitung ulang estimasi tanpa kurs, aturan atau harga supplier terbaru.
        pricingSnapshot: { settingsVersion: item.settingsVersion, pricingType: item.variant.pricingType, markupValue: item.variant.markupValue,
          sellingPrice: item.variant.sellingPrice, supplierPrice: item.supply.price, currency: item.supply.currency, rate: item.rate, rateId: item.rateId,
          rateBuffer: item.settings.rateBuffer, roundingStep: item.settings.roundingStep, unitCost: item.unit.unitCost,
          minimumMargin: item.limits.minimumMargin, minimumProfit: item.limits.minimumProfit, override: item.override ? 1 : 0, calculatedAt: new Date().toISOString() },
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
