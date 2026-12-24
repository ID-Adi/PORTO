import Decimal from "decimal.js-light";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { exchangeRates, financeEntries, financialAudit, orderItems, orders, providerOrders, providerProducts as products, providers, supplierBalances, syncLogs } from "../../db/schema/shop.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import { accounts, balanceOf, postEntry } from "../journal.js";
import { toIdr } from "../pricing.js";
import { ProviderError } from "../providers/contract.js";
import { demoProvider } from "../providers/demo.js";
import { demoEnabled, isLive, liveCodes, liveSuppliers, supplierCircuitOpen, supplierConfigured, supplierReader, type LiveCode } from "../providers/index.js";
import { readSettings } from "../settings.js";
import { synchronize } from "../sync.js";

const D = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_UP });
export const liveSupplierCodes = z.enum(liveCodes);
export const supplierCodes = z.enum([...liveCodes, "demo"]);
const byCode = (value: string) => and(eq(providers.code, value), isNull(providers.deletedAt));

/** Shop Bot memakai USD. Toko mencatatnya sebagai USDT 1:1 karena saldo supplier diisi dengan USDT dan buku hanya mengenal USDT. */
export async function configureSupplier(db: ShopDb, code: LiveCode, active: boolean) {
  const { name, baseUrl, credential } = liveSuppliers[code];
  const [updated] = await db.insert(providers).values({
    name, code, currency: "USDT", baseUrl,
    credentialReference: credential, isActive: active,
  }).onConflictDoUpdate({ target: providers.code, set: { isActive: active },
    setWhere: isNull(providers.deletedAt) }).returning({ active: providers.isActive });
  if (!updated) throw new ProviderError("DISABLED");
  return updated;
}

// Dashboard refreshes read only our local snapshot, never the remote API.
export async function supplierSnapshot(db: ShopDb, code: LiveCode, q: string, offset: number) {
  const [supplier] = await db.select({ id: providers.id, active: providers.isActive, sync: providers.lastSyncAt })
    .from(providers).where(byCode(code));
  const word = "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
  const filter = and(eq(products.providerId, supplier?.id ?? -1), eq(products.isActive, true),
    isNull(products.deletedAt), q ? or(ilike(products.name, word), ilike(products.externalProductId, word)) : undefined);
  const [{ total }] = await db.select({ total: count() }).from(products).where(filter);
  const rows = await db.select({ id: products.externalProductId, name: products.name, price: products.price,
    inStock: products.inStock, stock: products.stock, activation: products.requiresEmailActivation })
    .from(products).where(filter).orderBy(asc(products.name), asc(products.id)).limit(15).offset(offset);
  return { configured: supplierConfigured(code), active: supplier?.active ?? false,
    sync: supplier?.sync?.toISOString() ?? null, total, rows };
}

/** Status koneksi, saldo terakhir dan jumlah produk per supplier. Semua dari data tersimpan bertanda waktu. */
export async function supplierOverview(db: ShopDb) {
  const origin = shopConfig().origin;
  const rows = await db.select().from(providers).where(and(isNull(providers.deletedAt), demoEnabled() ? undefined : sql`${providers.code} <> 'demo'`)).orderBy(providers.priority, providers.id);
  const [fx] = await db.select().from(exchangeRates).where(and(eq(exchangeRates.baseCurrency, "USDT"), sql`${exchangeRates.effectiveAt} <= now()`)).orderBy(desc(exchangeRates.effectiveAt)).limit(1);
  const result = [];
  for (const p of rows) {
    const [stats] = await db.select({ total: sql<number>`count(*) filter (where ${products.isActive})::int`, available: sql<number>`count(*) filter (where ${products.isActive} and ${products.inStock})::int`,
      soldOut: sql<number>`count(*) filter (where ${products.isActive} and not ${products.inStock})::int`, missing: sql<number>`count(*) filter (where not ${products.isActive})::int` })
      .from(products).where(eq(products.providerId, p.id));
    const [read] = await db.select().from(supplierBalances).where(and(eq(supplierBalances.providerId, p.id), sql`${supplierBalances.actual} is not null`)).orderBy(desc(supplierBalances.id)).limit(1);
    const [last] = await db.select().from(supplierBalances).where(eq(supplierBalances.providerId, p.id)).orderBy(desc(supplierBalances.id)).limit(1);
    const logs = await db.select().from(syncLogs).where(eq(syncLogs.providerId, p.id)).orderBy(desc(syncLogs.id)).limit(10);
    const success = logs.find(l => l.status === "SUCCESS");
    const book = await balanceOf(db, accounts.supplier, { providerId: p.id, origin });
    const connected = [success?.finishedAt, read?.checkedAt].filter(d => d != null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    result.push({ id: p.id, code: p.code, name: p.name, currency: p.currency, active: p.isActive, configured: supplierConfigured(p.code), credential: isLive(p.code) ? liveSuppliers[p.code].credential : null,
      circuitOpen: supplierCircuitOpen(p.code), lastConnectedAt: connected, lastSyncAt: p.lastSyncAt, ...stats,
      balance: read ? { actual: read.actual!, checkedAt: read.checkedAt, difference: read.difference, pending: read.pendingUsdt, resolution: read.resolution, id: read.id,
        idr: fx ? toIdr(read.actual!, fx.rate) : null } : null,
      book: { usdt: new D(book.usdt).toFixed(), idr: book.idr.toString() }, rate: fx?.rate ?? null,
      // Kegagalan tetap terpisah. Saldo lama tidak diganti nol.
      lastError: last?.errorCode ?? logs.find(l => l.status === "FAILED" && l.id > (success?.id ?? 0))?.errorMessage ?? null,
      logs: logs.map(l => ({ id: l.id, status: l.status, trigger: l.trigger, total: l.totalProducts, created: l.createdProducts, updated: l.updatedProducts, priceChanges: l.priceChanges,
        missing: l.missingProducts, durationMs: l.durationMs, error: l.errorMessage, startedAt: l.startedAt, finishedAt: l.finishedAt })) });
  }
  // Baris supplier baru dibuat saat aktivasi pertama. Supplier yang diarsipkan tidak ditawarkan lagi.
  const known = new Set((await db.select({ code: providers.code }).from(providers)).map(p => p.code));
  const available = liveCodes.filter(c => !known.has(c)).map(c => ({ code: c, name: liveSuppliers[c].name, credential: liveSuppliers[c].credential, configured: supplierConfigured(c) }));
  return { suppliers: result, available, demo: demoEnabled() };
}

/** Menyimpan pembacaan API berdampingan dengan saldo buku. Tidak pernah mengubah jurnal. */
export async function checkBalance(db: ShopDb, supplier: string, transport: typeof fetch = fetch) {
  const [provider] = await db.select().from(providers).where(byCode(supplier));
  if (!provider?.isActive || (supplier === "demo" && !demoEnabled())) throw new ProviderError("DISABLED");
  const api = supplier === "demo" ? demoProvider : supplierReader(db, supplier, transport);
  const origin = shopConfig().origin;
  const read = async (tx: ShopDb) => {
    const [pending] = await tx.select({ value: sql<string>`coalesce(sum(${providerOrders.unitCost} * ${providerOrders.quantity}), 0)::text` }).from(providerOrders)
      .innerJoin(orderItems, eq(orderItems.id, providerOrders.orderItemId)).innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(and(eq(providerOrders.providerId, provider.id), eq(orders.origin, origin), sql`${providerOrders.purchaseStartedAt} is not null and ${providerOrders.amount} is null`, inArray(providerOrders.status, ["CLAIMED", "READY", "REVIEW"])));
    const book = await balanceOf(tx, accounts.supplier, { providerId: provider.id, origin });
    const [fx] = await tx.select().from(exchangeRates).where(and(eq(exchangeRates.baseCurrency, provider.currency), sql`${exchangeRates.effectiveAt} <= now()`)).orderBy(desc(exchangeRates.effectiveAt)).limit(1);
    return { pendingUsdt: pending.value, book: new D(book.usdt).toFixed(), rate: fx?.rate ?? null };
  };
  try {
    const { balance } = await api.getBalance();
    const { settings } = await readSettings(db);
    const [row] = await db.transaction(async tx => {
      await tx.select({ id: providers.id }).from(providers).where(eq(providers.id, provider.id)).for("update");
      const state = await read(tx);
      const difference = new D(balance).minus(state.book);
      const matched = difference.abs().lte(settings.alerts.balanceDifference);
      await tx.update(supplierBalances).set({ resolution: "SUPERSEDED" }).where(and(eq(supplierBalances.providerId, provider.id), eq(supplierBalances.resolution, "OPEN")));
      return tx.insert(supplierBalances).values({ providerId: provider.id, actual: balance, ...state, difference: difference.toFixed(), resolution: matched ? "MATCHED" : "OPEN" }).returning();
    });
    return { id: row.id, balance, checkedAt: row.checkedAt.toISOString(), book: row.book, difference: row.difference, resolution: row.resolution };
  } catch (error) {
    const failure = error instanceof ProviderError ? error : new ProviderError("INVALID");
    await db.insert(supplierBalances).values({ providerId: provider.id, ...(await read(db)), errorCode: failure.message, resolution: "FAILED" });
    throw failure;
  }
}

export const balanceDecision = z.strictObject({ action: z.enum(["ADJUST", "EXPLAIN"]), note: z.string().trim().min(5).max(200) });
/** Koreksi hanya atas keputusan admin, dan ditolak selama masih ada pembelian yang hasilnya belum pasti. */
export async function resolveBalance(db: ShopDb, actor: string, id: number, input: z.infer<typeof balanceDecision>) {
  const { action, note } = balanceDecision.parse(input);
  return db.transaction(async tx => {
    const [found] = await tx.select().from(supplierBalances).where(eq(supplierBalances.id, id));
    if (!found) throw Error("NOT_FOUND");
    await tx.select({ id: providers.id }).from(providers).where(eq(providers.id, found.providerId)).for("update");
    const [row] = await tx.select().from(supplierBalances).where(eq(supplierBalances.id, id)).for("update");
    if (row.resolution !== "OPEN" || row.difference === null) throw Error("INVALID_STATE");
    let entryId: number | null = null;
    if (action === "ADJUST") {
      if (new D(row.pendingUsdt).gt(0)) throw Error("PENDING_PURCHASES");
      const origin = shopConfig().origin;
      const book = await balanceOf(tx, accounts.supplier, { providerId: row.providerId, origin });
      // Buku yang berubah sesudah pembacaan membuat selisih tidak lagi sahih.
      if (!new D(book.usdt).eq(row.book)) throw Error("STALE_BALANCE");
      const difference = new D(row.difference), size = difference.abs();
      const average = new D(book.usdt).gt(0) && book.idr > BigInt(0) ? new D(book.idr.toString()).div(book.usdt) : row.rate ? new D(row.rate) : null;
      if (!average) throw Error("RATE_REQUIRED");
      const amount = size.times(average).toFixed(0);
      if (amount === "0") throw Error("INVALID_STATE");
      const [entry] = await tx.insert(financeEntries).values({ kind: difference.gt(0) ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT", category: "Koreksi saldo", note, amount, usdt: size.toFixed(),
        providerId: row.providerId, occurredAt: new Date(), actor, source: "RECONCILIATION", reference: "balance:" + id, idempotencyKey: "balance:" + id }).returning();
      await postEntry(tx, entry, origin);
      entryId = entry.id;
    }
    const [saved] = await tx.update(supplierBalances).set({ resolution: action === "ADJUST" ? "ADJUSTED" : "EXPLAINED", resolvedBy: actor, resolvedAt: new Date(), note, entryId })
      .where(eq(supplierBalances.id, id)).returning();
    await tx.insert(financialAudit).values({ actor, action: "BALANCE_" + action, entity: "balance:" + id, details: { difference: row.difference, note, entryId } });
    return saved;
  });
}
export async function balanceHistory(db: ShopDb, providerId: number, offset: number) {
  const rows = await db.select().from(supplierBalances).where(eq(supplierBalances.providerId, providerId)).orderBy(desc(supplierBalances.id)).limit(26).offset(offset);
  return { rows: rows.slice(0, 25), more: rows.length > 25 };
}

export async function syncSupplier(db: ShopDb, supplier: string, options: Parameters<typeof synchronize>[3] = {}, transport: typeof fetch = fetch) {
  if (supplier === "demo") {
    if (!demoEnabled()) throw new ProviderError("DISABLED");
    return synchronize(db, "demo", demoProvider, options);
  }
  const [provider] = await db.select({ active: providers.isActive }).from(providers).where(byCode(supplier));
  if (!provider?.active) throw new ProviderError("DISABLED");
  return synchronize(db, supplier, supplierReader(db, supplier, transport), options);
}

/** Lease per supplier lewat row lock dan log terakhir. Dua scheduler tidak menjalankan jadwal yang sama. */
export async function scheduledSync(db: ShopDb, supplier: string, intervalMinutes: number, run: () => Promise<unknown> = () => syncSupplier(db, supplier, { trigger: "SCHEDULE" })) {
  const due = await db.transaction(async tx => {
    const [provider] = await tx.select().from(providers).where(byCode(supplier)).for("update");
    if (!provider?.isActive) return false;
    const next = sql`now() + make_interval(mins => ${intervalMinutes})`;
    if (provider.nextSyncAt && provider.nextSyncAt > new Date()) return false;
    await tx.update(providers).set({ nextSyncAt: next }).where(eq(providers.id, provider.id));
    return true;
  });
  if (!due) return false;
  await run();
  return true;
}
