import { TRPCError } from "@trpc/server";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.js";
import { exchangeRates, orders, providerProducts, variants } from "../../db/schema/shop.js";
import { listing, saveListing } from "../../shop/catalog.js";
import { createInvoice } from "../../shop/billing/checkout.js";
import { gateways, methods } from "../../db/schema/shop.js";
import { checkoutDto, isBlocked, offer } from "../../shop/checkout.js";
import { purchaseForOwner } from "../../shop/fulfillment.js";
import { orderMargin } from "../../shop/margin.js";
import { decimal } from "../../shop/pricing.js";
import { catalogClient, demoEnabled } from "../../shop/providers/index.js";
import { configureSupplier, supplierCodes } from "../../shop/admin/supplier.js";
import { synchronize } from "../../shop/sync.js";
import { requirePermission, type Permission } from "../../shop/permissions.js";
import { authenticatedProcedure, protectedProcedure as adminProcedure, publicProcedure, router } from "../init.js";

// Hak toko yang sama dengan route REST. Admin yang izinnya dibatasi tidak bisa memutar lewat tRPC.
const allow = (permission: Permission) => adminProcedure.use(async ({ ctx, next }) => {
  try { await requirePermission(db, ctx.session.user, permission); }
  catch { throw new TRPCError({ code: "FORBIDDEN", message: "Izin toko tidak cukup." }); }
  return next();
});

async function safe<T>(fn: () => Promise<T>) {
  try { return await fn(); }
  catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Permintaan toko tidak dapat diproses." });
  }
}

const page = z.object({ after: z.int().nonnegative().default(0), limit: z.int().min(1).max(100).default(25) });
export const shopRouter = router({
  configureProdSeller: allow("shop.supplier.sync").input(z.boolean()).mutation(({ input }) => safe(() => configureSupplier(db, "prodseller", input))),
  sync: allow("shop.supplier.sync").input(supplierCodes).mutation(({ input }) =>
    safe(() => synchronize(db, input, catalogClient(db, input)))),
  supplies: allow("shop.product.manage").input(page).query(({ input }) => safe(async () =>
    db.select().from(providerProducts).where(gt(providerProducts.id, input.after))
      .orderBy(asc(providerProducts.id)).limit(input.limit))),
  publish: allow("shop.pricing.manage").input(listing).mutation(({ input }) => safe(() => saveListing(db, input))),
  setRate: allow("shop.pricing.manage").input(decimal.refine(n => /[1-9]/.test(n))).mutation(({ input }) => safe(async () => {
    await db.insert(exchangeRates).values({
      baseCurrency: "USDT", targetCurrency: "IDR", rate: input, effectiveAt: new Date(), source: "admin",
    });
  })),
  margin: allow("shop.finance.view").input(z.string().max(64)).query(({ input }) => safe(() => orderMargin(db, input))),
  review: allow("shop.order.review").input(page).query(({ input }) => safe(async () =>
    db.select({ invoice: orders.invoiceNumber, total: orders.grandTotal, id: orders.id }).from(orders)
      .where(and(inArray(orders.status, ["REVIEW","MANUAL_REVIEW"]), gt(orders.id, input.after))).orderBy(orders.id).limit(input.limit))),
  catalog: publicProcedure.input(page).query(({ input }) => safe(async () => {
    const rows = await db.select({ id: variants.id }).from(variants)
      .where(and(gt(variants.id, input.after), eq(variants.isActive, true))).orderBy(variants.id).limit(input.limit);
    const items = [];
    for (const { id } of rows) {
      try {
        const { variant, product, unitPrice, supply } = await offer(db, id, 1);
        items.push({ variantId: id, variantName: variant.name, productName: product.name, slug: product.slug,
          thumbnail: product.thumbnail, description: product.description, terms: product.termsAndConditions,
          price: unitPrice, currency: "IDR", requiresEmailActivation: supply.requiresEmailActivation });
      } catch (error) {
        if (!isBlocked(error)) throw error;
      }
    }
    return { items, next: rows.length === input.limit ? rows.at(-1)?.id : null };
  })),
  checkout: authenticatedProcedure.input(checkoutDto).mutation(({ ctx, input }) => safe(async () => {
    if (!demoEnabled()) throw new Error("PAYMENT_UNAVAILABLE");
    const [method] = await db.select({ id: methods.id }).from(methods)
      .innerJoin(gateways, eq(gateways.id, methods.paymentGatewayId))
      .where(and(eq(gateways.code, "mock"), eq(methods.isActive, true))).orderBy(methods.sortOrder).limit(1);
    if (!method) throw new Error("PAYMENT_UNAVAILABLE");
    const payment = await createInvoice(db, ctx.session.user, {
      idempotencyKey: input.checkoutKey, paymentMethodId: method.id,
      lines: input.lines.map(l => ({ productVariantId: l.variantId, quantity: l.quantity, activationEmails: l.emails })),
    }, input.lines.map(l => l.expectedPrice));
    const [row] = await db.select({ invoiceNumber: orders.invoiceNumber }).from(orders).where(eq(orders.id, payment.orderId));
    return row;
  })),
  purchase: authenticatedProcedure.input(z.string().max(64)).query(({ ctx, input }) =>
    safe(() => purchaseForOwner(db, ctx.session.user.id, input))),
});
