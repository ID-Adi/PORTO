import { and, eq, inArray, isNull } from "drizzle-orm";
import { priceHistory, productProviders, providerProducts, providers, syncLogs, variants } from "../db/schema/shop.js";
import { scheduledSync, syncSupplier } from "./admin/supplier.js";
import { sellable } from "./checkout.js";
import { shopConfig } from "./config.js";
import type { ShopDb } from "./database.js";
import { exceeds } from "./pricing.js";
import { ProviderError, type SupplierReader } from "./providers/contract.js";
import { liveCodes, liveSuppliers, supplierReader, type LiveCode } from "./providers/index.js";
import { readSettings } from "./settings.js";
import { catalogState } from "./store.js";
import { followPrice, pruneSyncLogs } from "./sync.js";

type Supply = Pick<typeof providerProducts.$inferSelect, "id" | "externalProductId" | "lastSyncAt">;
// Kuota ProdSeller 300 per 15 menit: 15 untuk daftar, 150 untuk detail, sisanya untuk checkout dan admin.
const detailsPerRun = 10, soldPerRun = 8, reuseMs = 15_000, trustMs = 180_000;
const checked = new Map<number, number>();

/** Membaca satu produk langsung dari supplier. Harga ikut diperbarui dengan aturan yang sama seperti sinkronisasi. */
export async function refreshSupply(db: ShopDb, supply: Supply, api: Pick<SupplierReader, "getProductById">) {
  checked.set(supply.id, Date.now());
  let live;
  try { live = await api.getProductById(supply.externalProductId); }
  catch (error) {
    if (!(error instanceof ProviderError) || error.status !== 404) throw error;
    await db.update(providerProducts).set({ inStock: false, lastSyncAt: new Date() }).where(eq(providerProducts.id, supply.id));
    return;
  }
  await db.transaction(async tx => {
    const [row] = await tx.select().from(providerProducts).where(eq(providerProducts.id, supply.id)).for("update");
    const stock = live.stock ?? null;
    await tx.update(providerProducts).set({ price: live.price, stock, inStock: (live.inStock ?? (stock === null ? row.inStock : true)) && stock !== 0, lastSyncAt: new Date() })
      .where(eq(providerProducts.id, supply.id));
    if (exceeds(row.price, live.price, "0") || exceeds(live.price, row.price, "0")) {
      await tx.insert(priceHistory).values({ providerProductId: supply.id, previousPrice: row.price, price: live.price });
      await followPrice(tx, supply.id, live.price, (await readSettings(tx)).settings);
    }
  });
}

/** Detail semua produk yang tersedia, bergiliran dari yang paling lama tidak dicek. Produk yang sedang dijual didahulukan. */
export async function refreshDetails(db: ShopDb, code: LiveCode, transport: typeof fetch = fetch) {
  const api = supplierReader(db, code, transport);
  const sold = new Set((await sellable(db, eq(providers.code, code), eq(providerProducts.inStock, true))).map(r => r.supply.id));
  const rows = await db.select({ id: providerProducts.id, externalProductId: providerProducts.externalProductId, lastSyncAt: providerProducts.lastSyncAt }).from(providerProducts)
    .innerJoin(providers, eq(providers.id, providerProducts.providerId))
    .where(and(eq(providers.code, code), eq(providerProducts.isActive, true), isNull(providerProducts.deletedAt), eq(providerProducts.inStock, true)));
  rows.sort((a, b) => (checked.get(a.id) ?? 0) - (checked.get(b.id) ?? 0) || a.id - b.id);
  const first = rows.filter(r => sold.has(r.id)).slice(0, soldPerRun);
  const due = [...first, ...rows.filter(r => !sold.has(r.id)).slice(0, detailsPerRun - first.length)];
  for (const supply of due) {
    try { await refreshSupply(db, supply, api); }
    catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      // Kuota atau koneksi bermasalah. Sisanya menunggu putaran berikutnya.
      return;
    }
  }
}

export async function pollSupplier(db: ShopDb, code: LiveCode, intervalMinutes: number, transport: typeof fetch = fetch) {
  const ran = await scheduledSync(db, code, intervalMinutes, () => syncSupplier(db, code, { trigger: "SCHEDULE" }, transport));
  if (!ran) return false;
  if (liveSuppliers[code].detailStock) await refreshDetails(db, code, transport);
  await pruneSyncLogs(db);
  return true;
}

/**
 * Pemeriksaan terakhir sebelum invoice. Hasil disimpan, lalu checkout menghitung ulang harga dan stok dari database.
 * Bila supplier tidak menjawab, data yang berumur paling lama 3 menit masih dipakai. Lebih tua dari itu ditolak.
 */
export async function verifyLive(db: ShopDb, variantIds: number[], transport: typeof fetch = fetch) {
  if (shopConfig().demo) return;
  const rows = await db.select({ id: providerProducts.id, externalProductId: providerProducts.externalProductId, lastSyncAt: providerProducts.lastSyncAt, code: providers.code })
    .from(productProviders).innerJoin(providerProducts, eq(providerProducts.id, productProviders.providerProductId))
    .innerJoin(providers, eq(providers.id, providerProducts.providerId)).innerJoin(variants, eq(variants.id, productProviders.productVariantId))
    .where(and(inArray(variants.id, variantIds), inArray(providers.code, [...liveCodes]), eq(providers.isActive, true),
      eq(productProviders.isActive, true), isNull(productProviders.deletedAt), eq(providerProducts.isActive, true)));
  // Satu pembaca per supplier, supaya beberapa barang cukup dengan satu pembacaan daftar.
  const readers = new Map<string, SupplierReader>();
  const reader = (code: string) => {
    const api = readers.get(code) ?? supplierReader(db, code, transport);
    readers.set(code, api);
    return api;
  };
  await Promise.all([...new Map(rows.map(r => [r.id, r])).values()].map(async supply => {
    if (Date.now() - (checked.get(supply.id) ?? 0) < reuseMs) return;
    try { await refreshSupply(db, supply, reader(supply.code)); }
    catch (error) {
      checked.delete(supply.id);
      if (!(error instanceof ProviderError)) throw error;
      if (Date.now() - supply.lastSyncAt.getTime() > trustMs) throw Error("UNAVAILABLE");
    }
  }));
}

/** Menjalankan pengecekan di proses API. Lease di database mencegah dua proses mengecek bersamaan. */
export function startSupplierPoller(db: ShopDb) {
  const { env, demo } = shopConfig();
  if (demo || !env.SHOP_SCHEDULED_SYNC) return;
  // Tiap supplier punya giliran sendiri. Gangguan pada satu supplier tidak menahan yang lain.
  for (const code of liveCodes) {
    let busy = false;
    const run = async () => {
      if (busy) return;
      busy = true;
      try { await pollSupplier(db, code, env.SHOP_SYNC_INTERVAL_MINUTES); }
      catch (error) { console.warn("[shop-live] supplier check failed", code, error instanceof ProviderError ? error.message : ""); }
      finally { busy = false; }
    };
    void run();
    setInterval(run, 15_000).unref();
  }
}

/**
 * Pemberitahuan bahwa harga atau stok di toko berubah. Isinya sengaja kosong: browser membaca ulang lewat API publik,
 * jadi aturan tampil tetap di satu tempat. Database hanya dibaca saat ada pengunjung yang tersambung.
 */
export class CatalogFeed {
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private state: string | undefined;
  private busy = false;
  constructor(private db: ShopDb, private everyMs = 5_000) {}
  get size() { return this.listeners.size; }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    this.timer ??= setInterval(() => void this.check(), this.everyMs).unref();
    void this.check();
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) { clearInterval(this.timer); this.timer = undefined; }
    };
  }
  async check() {
    if (this.busy) return;
    this.busy = true;
    try {
      const next = await catalogState(this.db);
      const changed = this.state !== undefined && this.state !== next;
      this.state = next;
      if (changed) for (const listener of this.listeners) listener();
    } catch { console.warn("[shop-live] catalog check failed"); }
    finally { this.busy = false; }
  }
}
