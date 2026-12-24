import { sql } from "drizzle-orm";
import { heartbeats } from "../../db/schema/shop.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import { supplierCircuitOpen } from "../providers/index.js";

// Pengukuran per proses. Dipakai untuk melihat gejala, bukan metrik lintas replika.
const samples: { ms: number; error: boolean }[] = [];
export function measure(ms: number, status: number) {
  samples.push({ ms, error: status >= 500 });
  if (samples.length > 500) samples.shift();
}
function latency() {
  const sorted = samples.map(s => s.ms).sort((a, b) => a - b);
  const at = (p: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : null;
  return { samples: sorted.length, p50: at(0.5), p95: at(0.95), errors: samples.filter(s => s.error).length };
}
export async function beat(db: ShopDb, name: string, detail: Record<string, unknown> = {}) {
  const at = new Date();
  await db.insert(heartbeats).values({ name, at, detail }).onConflictDoUpdate({ target: heartbeats.name, set: { at, detail } });
}

export async function operations(db: ShopDb) {
  const result = await db.execute(sql`select
    (select count(*) from shop_provider_orders where status in ('READY','CLAIMED','POLLING'))::int as "jobs",
    (select extract(epoch from now() - min(o.paid_at)) from shop_provider_orders j join shop_order_items i on i.id = j.order_item_id join shop_orders o on o.id = i.order_id where j.status in ('READY','CLAIMED','POLLING'))::int as "oldestJobSeconds",
    (select count(*) from shop_provider_orders where status = 'CLAIMED' and next_retry_at < now())::int as "expiredLeases",
    (select count(*) from shop_provider_orders where status = 'REVIEW')::int as "deadJobs",
    (select count(*) from shop_orders where status in ('MANUAL_REVIEW','REVIEW'))::int as "manualReview",
    (select count(*) from shop_payment_webhooks where processing_status = 'RETRY')::int as "webhookRetry",
    (select count(*) from shop_payment_webhooks where processing_status = 'REJECTED' and received_at > now() - interval '24 hours')::int as "webhookRejected24h",
    (select count(*) from shop_payments where status in ('CREATED','PENDING'))::int as "openPayments",
    (select extract(epoch from now() - min(created_at)) from shop_payments where status in ('CREATED','PENDING'))::int as "oldestPaymentSeconds",
    (select count(*) from shop_refunds where status in ('APPROVED','PROCESSING') and review_reason is null)::int as "refundQueue",
    (select count(*) from shop_refunds where review_reason is not null and status = 'PROCESSING')::int as "refundHeld",
    (select count(*) from shop_notifications where sent_at is null)::int as "emailQueue",
    (select count(*) from shop_notifications where sent_at is null and attempts >= 8)::int as "emailDead",
    (select count(*) from shop_provider_sync_logs where status = 'FAILED' and started_at > now() - interval '24 hours')::int as "syncFailed24h",
    (select coalesce(max(jsonb_array_length(hits)), 0) from shop_provider_budget)::int as "supplierRequests15m",
    (select avg(extract(epoch from completed_at - paid_at)) from shop_orders where completed_at > now() - interval '30 days')::int as "fulfillmentSeconds",
    (select count(*) from shop_payments p where p.paid_at is not null and not exists (select 1 from shop_journals j where j.key = 'payment:' || p.id))::int as "unpostedPayments",
    (select count(*) from shop_settlements where status = 'DISPUTED')::int as "settlementDisputed"`) as unknown as Record<string, number | null>[] | { rows: Record<string, number | null>[] };
  const [counts] = Array.isArray(result) ? result : result.rows;
  const beats = await db.select().from(heartbeats).orderBy(heartbeats.name);
  return { counts, latency: latency(), supplierCircuitOpen: supplierCircuitOpen(), mode: shopConfig().origin,
    heartbeats: beats.map(b => ({ ...b, stale: Date.now() - b.at.getTime() > (b.name === "rate" ? 7_200_000 : 120_000) })), checkedAt: new Date() };
}

export async function ready(db: ShopDb) {
  try { await db.execute(sql`select 1 from shop_journals limit 1`); return true; }
  catch { return false; }
}
