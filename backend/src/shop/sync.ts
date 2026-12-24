import { and, eq, gt, isNull, lt, notInArray, sql } from "drizzle-orm";
import { priceHistory, productProviders, providerProducts as catalog, providers, syncLogs } from "../db/schema/shop.js";
import type { ShopDb } from "./database.js";
import { exceeds } from "./pricing.js";
import { readSettings, type Settings } from "./settings.js";
import { catalogDto, ProviderError, type DigitalProductProvider } from "./providers/contract.js";

/** Kenaikan di atas batas menunggu persetujuan admin. Kenaikan wajar mengikuti repricing otomatis. */
export async function followPrice(db: ShopDb, supplyId: number, price: string, settings: Settings) {
  if (!settings.autoReprice) return;
  const links = await db.select().from(productProviders).where(eq(productProviders.providerProductId, supplyId));
  for (const link of links) if (link.approvedCost !== null && !exceeds(link.approvedCost, price, settings.maximumCostIncrease)) {
    await db.update(productProviders).set({ approvedCost: price }).where(eq(productProviders.id, link.id));
  }
}

/** Cek tiap menit menghasilkan ribuan log tanpa isi. Log yang mencatat perubahan atau kegagalan tetap disimpan. */
export const pruneSyncLogs = (db: ShopDb) => db.delete(syncLogs).where(and(
  eq(syncLogs.trigger, "SCHEDULE"), eq(syncLogs.status, "SUCCESS"), eq(syncLogs.createdProducts, 0), eq(syncLogs.priceChanges, 0), eq(syncLogs.missingProducts, 0),
  lt(syncLogs.startedAt, sql`now() - interval '1 day'`), sql`not exists (select 1 from shop_price_history h where h.sync_log_id = ${syncLogs.id})`));

export async function synchronize(db: ShopDb, code: string, api: Pick<DigitalProductProvider, "getProducts">, options: { trigger?: "MANUAL" | "SCHEDULE" | "RETRY"; confirmMissing?: boolean } = {}) {
  const began = Date.now();
  const [provider] = await db.select().from(providers).where(and(
    eq(providers.code, code), eq(providers.isActive, true), isNull(providers.deletedAt),
  ));
  if (!provider) throw new ProviderError("DISABLED");
  const providerId = provider.id;
  const [log] = await db.insert(syncLogs).values({ providerId, status: "RUNNING", trigger: options.trigger ?? "MANUAL" }).returning();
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
      const previous = await tx.select({ id: catalog.externalProductId, row: catalog.id, price: catalog.price, stock: catalog.stock, active: catalog.isActive }).from(catalog)
        .where(eq(catalog.providerId, providerId));
      const existing = new Map(previous.map(p => [p.id, p]));
      const received = new Set(products.map(p => p.id));
      const missing = previous.filter(p => p.active && !received.has(p.id));
      // Respons yang tiba-tiba kosong atau kehilangan lebih dari separuh katalog dianggap tidak lengkap.
      const activeCount = previous.filter(p => p.active).length;
      if (!options.confirmMissing && activeCount > 0 && (!products.length || (activeCount >= 4 && missing.length * 2 > activeCount))) throw new ProviderError("HTTP", 206);
      const { settings } = await readSettings(tx);
      let priceChanges = 0;
      const createdProducts = products.filter(p => !existing.has(p.id)).length;
      const now = new Date();
      for (const p of products) {
        const deliveryType = p.requiresEmailActivation ? "EMAIL" : p.delivery.type === "instant" ? "INSTANT" : "CUSTOM";
        const data = {
          name: p.name, price: p.price, publicPrice: p.publicPrice ?? null, currency: provider.currency,
          // Daftar ProdSeller tidak memuat jumlah stok. Angka dari endpoint detail dipertahankan selama produk masih tersedia.
          stock: p.stock !== undefined ? p.stock : p.inStock ? existing.get(p.id)?.stock || null : null, inStock: p.inStock && p.stock !== 0, sold: p.sold ?? null,
          description: p.description ?? null, imageUrl: p.imageUrl ?? null, externalDelivery: p.delivery.type,
          requiresEmailActivation: p.requiresEmailActivation, deliveryType,
          lastSyncAt: now, isActive: true, deletedAt: null, missingSince: null,
        } satisfies Partial<typeof catalog.$inferInsert>;
        const [saved] = await tx.insert(catalog).values({ ...data, providerId, externalProductId: p.id })
          .onConflictDoUpdate({ target: [catalog.providerId, catalog.externalProductId], set: data }).returning({ id: catalog.id });
        const before = existing.get(p.id)?.price;
        if (before === undefined || exceeds(before, p.price, "0") || exceeds(p.price, before, "0")) {
          await tx.insert(priceHistory).values({ providerProductId: saved.id, syncLogId: log.id, previousPrice: before ?? null, price: p.price });
          if (before !== undefined) priceChanges++;
        }
        if (before !== undefined) await followPrice(tx, saved.id, p.price, settings);
      }
      // A complete, validated list is the only source of tombstones.
      await tx.update(catalog).set({ isActive: false, inStock: false, missingSince: now }).where(and(
        eq(catalog.providerId, providerId), notInArray(catalog.externalProductId, products.map(p => p.id)), eq(catalog.isActive, true),
      ));
      await tx.update(providers).set({ lastSyncAt: now }).where(eq(providers.id, providerId));
      const summary = { totalProducts: count, createdProducts, updatedProducts: count - createdProducts, priceChanges,
        missingProducts: missing.length, durationMs: Date.now() - began };
      await tx.update(syncLogs).set({ ...summary, status: "SUCCESS", finishedAt: now }).where(eq(syncLogs.id, log.id));
      await tx.update(syncLogs).set({ status: "FAILED", errorMessage: "STALE", finishedAt: now })
        .where(and(eq(syncLogs.providerId, providerId), eq(syncLogs.status, "RUNNING"),
          lt(syncLogs.startedAt, sql`now() - interval '1 hour'`)));
      return summary;
    });
  } catch (error) {
    const safe = error instanceof ProviderError ? error : new ProviderError("INVALID");
    await db.update(syncLogs).set({ status: "FAILED", totalProducts: count, failedProducts: count, durationMs: Date.now() - began,
      errorMessage: safe.message, finishedAt: new Date() }).where(eq(syncLogs.id, log.id));
    throw safe;
  }
}
