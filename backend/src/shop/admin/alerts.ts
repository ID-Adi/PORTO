import Decimal from "decimal.js-light";
import { and, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { financialAudit, heartbeats, productProviders, providerProducts, providers, shopAlerts, supplierBalances, variants } from "../../db/schema/shop.js";
import { currentRate, evaluate, isBlocked, sellable } from "../checkout.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import { increasePercent } from "../pricing.js";
import { demoEnabled } from "../providers/index.js";
import { readSettings } from "../settings.js";

type Found = { key: string; kind: string; severity: "INFO" | "WARNING" | "CRITICAL"; message: string; details?: Record<string, string | number | null> };
const D = Decimal.clone({ precision: 40 });

async function conditions(db: ShopDb): Promise<Found[]> {
  const rules = await readSettings(db);
  const { settings: { alerts, ...settings } } = rules;
  const found: Found[] = [];
  const origin = shopConfig().origin;
  const count = async (query: ReturnType<typeof sql>) => {
    const result = await db.execute(query) as unknown as { value: number }[] | { rows: { value: number }[] };
    return Number((Array.isArray(result) ? result : result.rows)[0].value);
  };

  const active = await db.select().from(providers).where(and(eq(providers.isActive, true), isNull(providers.deletedAt), demoEnabled() ? undefined : sql`${providers.code} <> 'demo'`));
  for (const p of active) {
    const [last] = await db.select().from(supplierBalances).where(and(eq(supplierBalances.providerId, p.id), sql`${supplierBalances.actual} is not null`)).orderBy(desc(supplierBalances.id)).limit(1);
    if (!last) continue;
    if (new D(last.actual!).lt(alerts.supplierBalance)) found.push({ key: "balance-low:" + p.id, kind: "LOW_BALANCE", severity: "CRITICAL", message: `Saldo ${p.name} di bawah ambang`, details: { balance: last.actual, threshold: alerts.supplierBalance } });
    if (last.resolution === "OPEN") found.push({ key: "balance-diff:" + p.id, kind: "BALANCE_DIFFERENCE", severity: "WARNING", message: `Saldo ${p.name} berbeda dari buku`, details: { difference: last.difference, checkId: last.id } });
  }

  let rate = null;
  try { rate = await currentRate(db, "USDT", rules.settings); }
  catch (error) { if (!isBlocked(error)) throw error; found.push({ key: "rate", kind: error.message, severity: "CRITICAL", message: error.message === "RATE_STALE" ? "Kurs melewati umur maksimum. Penjualan berhenti." : "Kurs belum tersedia. Penjualan berhenti." }); }
  const [auto] = rules.settings.autoRate ? await db.select().from(heartbeats).where(eq(heartbeats.name, "rate")) : [];
  if (auto?.detail?.status === "HELD") found.push({ key: "rate-jump", kind: "RATE_JUMP", severity: "CRITICAL", message: `Kurs otomatis Rp${auto.detail.rate} ditahan karena berbeda lebih dari 5% dari kurs aktif`, details: { rate: String(auto.detail.rate), source: String(auto.detail.source) } });
  if (auto?.detail?.status === "SOURCE_FAILED") found.push({ key: "rate-source", kind: "RATE_SOURCE", severity: "WARNING", message: "Sumber kurs otomatis tidak bisa dibaca. Kurs terakhir masih dipakai." });
  if (rate) for (const source of await sellable(db)) {
    try { evaluate(source, rate, 1, rules); }
    catch (error) {
      if (!isBlocked(error)) throw error;
      if (error.message === "MARGIN_BLOCKED") found.push({ key: `margin:${source.variant.id}:${source.link.id}`, kind: "LOW_MARGIN", severity: "CRITICAL", message: `${source.product.name} di bawah batas laba dan tidak dijual`, details: { variantId: source.variant.id, sku: source.variant.sku } });
    }
  }
  const links = await db.select({ id: productProviders.id, approved: productProviders.approvedCost, price: providerProducts.price, name: providerProducts.name, variantId: variants.id }).from(productProviders)
    .innerJoin(providerProducts, eq(providerProducts.id, productProviders.providerProductId)).innerJoin(variants, eq(variants.id, productProviders.productVariantId))
    .where(and(eq(productProviders.isActive, true), isNull(productProviders.deletedAt), isNull(variants.deletedAt), sql`${productProviders.approvedCost} is not null and ${providerProducts.price} > ${productProviders.approvedCost}`)).limit(500);
  for (const l of links) {
    const rise = increasePercent(l.approved!, l.price);
    if (rise === null || new D(rise).lte(alerts.priceIncrease)) continue;
    const blocked = new D(rise).gt(settings.maximumCostIncrease);
    found.push({ key: "cost:" + l.id, kind: "PRICE_INCREASE", severity: blocked ? "CRITICAL" : "WARNING", message: `Harga supplier ${l.name} naik ${new D(rise).toFixed(1)}%`, details: { linkId: l.id, variantId: l.variantId, approved: l.approved, price: l.price } });
  }

  const late = await count(sql`select count(*)::int as value from shop_settlements where status in ('PENDING','PARTIALLY_SETTLED') and due_at < now()`);
  if (late) found.push({ key: "settlement-late", kind: "SETTLEMENT_LATE", severity: "WARNING", message: `${late} settlement melewati jatuh tempo`, details: { count: late } });
  const waiting = await count(sql`select count(*)::int as value from shop_payments p join shop_orders o on o.id = p.order_id left join shop_settlement_items i on i.payment_id = p.id
    where o.origin = ${origin} and i.id is null and p.status = 'PAID' and p.paid_at < now() - make_interval(days => ${settings.settlementDays + 1})`);
  if (waiting) found.push({ key: "settlement-missing", kind: "SETTLEMENT_LATE", severity: "INFO", message: `${waiting} pembayaran belum masuk settlement`, details: { count: waiting } });
  const disputed = await count(sql`select count(*)::int as value from shop_settlements where status = 'DISPUTED'`);
  if (disputed) found.push({ key: "settlement-disputed", kind: "SETTLEMENT_DIFFERENCE", severity: "CRITICAL", message: `${disputed} settlement berselisih`, details: { count: disputed } });

  const paid = await count(sql`select count(*)::int as value from shop_payments p join shop_orders o on o.id = p.order_id where o.origin = ${origin} and p.paid_at > now() - interval '30 days'`);
  const refunded = await count(sql`select count(distinct r.payment_id)::int as value from shop_refunds r join shop_orders o on o.id = r.order_id where o.origin = ${origin} and r.status = 'COMPLETED' and r.completed_at > now() - interval '30 days'`);
  // Sampel kecil tidak bermakna sebagai rasio.
  if (paid >= 10 && refunded * 100 > Number(alerts.refundRatio) * paid) found.push({ key: "refund-ratio", kind: "REFUND_RATIO", severity: "WARNING", message: "Rasio refund 30 hari melewati ambang", details: { paid, refunded } });

  const stuck = await count(sql`select count(*)::int as value from shop_provider_orders j join shop_order_items i on i.id = j.order_item_id join shop_orders o on o.id = i.order_id
    where o.origin = ${origin} and o.status in ('PROCESSING','PARTIALLY_COMPLETED') and j.status in ('READY','CLAIMED','POLLING') and o.paid_at < now() - make_interval(mins => ${alerts.fulfillmentMinutes})`);
  if (stuck) found.push({ key: "fulfillment-stuck", kind: "FULFILLMENT_STUCK", severity: "CRITICAL", message: `${stuck} pengiriman melewati batas waktu`, details: { count: stuck } });
  const review = await count(sql`select count(*)::int as value from shop_orders where origin = ${origin} and status in ('MANUAL_REVIEW','REVIEW')`);
  if (review) found.push({ key: "manual-review", kind: "MANUAL_REVIEW", severity: "WARNING", message: `${review} pesanan menunggu tinjauan`, details: { count: review } });
  const unposted = await count(sql`select ((select count(*) from shop_payments p where p.paid_at is not null and not exists (select 1 from shop_journals j where j.key = 'payment:' || p.id))
    + (select count(*) from shop_order_deliveries d join shop_provider_orders p on p.id = d.provider_order_id where d.status = 'DELIVERED' and p.amount is not null and not exists (select 1 from shop_journals j where j.key = 'sale:' || d.id)))::int as value`);
  if (unposted) found.push({ key: "journal-gap", kind: "TRANSACTION_DIFFERENCE", severity: "CRITICAL", message: `${unposted} transaksi belum terjurnal`, details: { count: unposted } });
  return found;
}

/** Satu baris terbuka per kondisi. Kondisi yang hilang menutup barisnya, sehingga kemunculan berikutnya menjadi peringatan baru. */
export async function evaluateAlerts(db: ShopDb) {
  const found = await conditions(db);
  return db.transaction(async tx => {
    const now = new Date();
    for (const f of found) await tx.insert(shopAlerts).values({ ...f, lastSeenAt: now })
      .onConflictDoUpdate({ target: shopAlerts.key, targetWhere: sql`resolved_at IS NULL`, set: { severity: f.severity, kind: f.kind, message: f.message, details: f.details ?? null, lastSeenAt: now } });
    const resolved = await tx.update(shopAlerts).set({ resolvedAt: now })
      .where(and(isNull(shopAlerts.resolvedAt), found.length ? notInArray(shopAlerts.key, found.map(f => f.key)) : undefined)).returning({ id: shopAlerts.id });
    return { open: found.length, resolved: resolved.length };
  });
}
export const listAlerts = (db: ShopDb, history = false) => db.select().from(shopAlerts).where(history ? undefined : isNull(shopAlerts.resolvedAt))
  .orderBy(sql`${shopAlerts.resolvedAt} is not null`, sql`case ${shopAlerts.severity} when 'CRITICAL' then 0 when 'WARNING' then 1 else 2 end`, desc(shopAlerts.id)).limit(100);
export async function acknowledge(db: ShopDb, actor: string, ids: number[]) {
  const rows = await db.update(shopAlerts).set({ acknowledgedBy: actor }).where(and(inArray(shopAlerts.id, ids), isNull(shopAlerts.resolvedAt))).returning({ id: shopAlerts.id });
  if (rows.length) await db.insert(financialAudit).values({ actor, action: "ALERT_ACK", entity: "alerts", details: { ids: rows.map(r => r.id) } });
  return { acknowledged: rows.length };
}
