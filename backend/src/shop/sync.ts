import { and, eq, gt, isNull, lt, notInArray, sql } from "drizzle-orm";
import { providerProducts as catalog, providers, syncLogs } from "../db/schema/shop.js";
import type { ShopDb } from "./database.js";
import { catalogDto, ProviderError, type DigitalProductProvider } from "./providers/contract.js";

export async function synchronize(db: ShopDb, code: string, api: Pick<DigitalProductProvider, "getProducts">) {
  const [provider] = await db.select().from(providers).where(and(
    eq(providers.code, code), eq(providers.isActive, true), isNull(providers.deletedAt),
  ));
  if (!provider) throw new ProviderError("DISABLED");
  const providerId = provider.id;
  const [log] = await db.insert(syncLogs).values({ providerId, status: "RUNNING" }).returning();
  let count = 0;
  try {
    const rows = await api.getProducts();
    count = rows.length;
    const { products } = catalogDto.parse({ products: rows });
    if (new Set(products.map(p => p.id)).size !== count) throw new ProviderError("INVALID");
    return await db.transaction(async tx => {
      const [active] = await tx.select().from(providers).where(and(
        eq(providers.id, providerId), eq(providers.isActive, true), isNull(providers.deletedAt),
      )).for("update");
      if (!active || active.currency !== provider.currency) throw new ProviderError("DISABLED");
      const [newer] = await tx.select({ id: syncLogs.id }).from(syncLogs).where(and(
        eq(syncLogs.providerId, providerId), gt(syncLogs.id, log.id), eq(syncLogs.status, "SUCCESS"),
      ));
      if (newer) throw new ProviderError("INVALID");
      const previous = await tx.select({ id: catalog.externalProductId }).from(catalog)
        .where(eq(catalog.providerId, providerId));
      const existing = new Set(previous.map(p => p.id));
      const createdProducts = products.filter(p => !existing.has(p.id)).length;
      const now = new Date();
      for (const p of products) {
        const deliveryType = p.requiresEmailActivation ? "EMAIL" : p.delivery.type === "instant" ? "INSTANT" : "CUSTOM";
        const data = {
          name: p.name, price: p.price, publicPrice: p.publicPrice ?? null, currency: provider.currency,
          stock: p.stock ?? null, inStock: p.inStock && p.stock !== 0, sold: p.sold ?? null,
          description: p.description ?? null, imageUrl: p.imageUrl ?? null, externalDelivery: p.delivery.type,
          requiresEmailActivation: p.requiresEmailActivation, deliveryType,
          lastSyncAt: now, isActive: true, deletedAt: null,
        } satisfies Partial<typeof catalog.$inferInsert>;
        await tx.insert(catalog).values({ ...data, providerId, externalProductId: p.id })
          .onConflictDoUpdate({ target: [catalog.providerId, catalog.externalProductId], set: data });
      }
      // A complete, validated list is the only source of tombstones.
      await tx.update(catalog).set({ isActive: false, inStock: false }).where(and(
        eq(catalog.providerId, providerId), notInArray(catalog.externalProductId, products.map(p => p.id)), eq(catalog.isActive, true),
      ));
      await tx.update(providers).set({ lastSyncAt: now }).where(eq(providers.id, providerId));
      const summary = { totalProducts: count, createdProducts, updatedProducts: count - createdProducts };
      await tx.update(syncLogs).set({ ...summary, status: "SUCCESS", finishedAt: now }).where(eq(syncLogs.id, log.id));
      await tx.update(syncLogs).set({ status: "FAILED", errorMessage: "STALE", finishedAt: now })
        .where(and(eq(syncLogs.providerId, providerId), eq(syncLogs.status, "RUNNING"),
          lt(syncLogs.startedAt, sql`now() - interval '1 hour'`)));
      return summary;
    });
  } catch (error) {
    const safe = error instanceof ProviderError ? error : new ProviderError("INVALID");
    await db.update(syncLogs).set({ status: "FAILED", totalProducts: count, failedProducts: count,
      errorMessage: safe.message, finishedAt: new Date() }).where(eq(syncLogs.id, log.id));
    throw safe;
  }
}
