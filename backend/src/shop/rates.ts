import Decimal from "decimal.js-light";
import { and, desc, eq, lte } from "drizzle-orm";
import { z } from "zod";
import { exchangeRates, heartbeats } from "../db/schema/shop.js";
import { evaluateAlerts } from "./admin/alerts.js";
import { beat } from "./admin/operations.js";
import { shopConfig } from "./config.js";
import type { ShopDb } from "./database.js";
import { readSettings } from "./settings.js";

const D = Decimal.clone({ precision: 40 });
const HOUR = 3600_000, RETRY = 5 * 60_000;
/** Lonjakan di atas ini ditahan sampai admin mengisi kurs sendiri atau pasar kembali. */
export const maxJumpPercent = 5;

const amount = z.coerce.string().regex(/^\d{4,6}(\.\d{1,10})?$/);
const fresh = z.number().refine(at => Math.abs(Date.now() - at * 1000) < HOUR);
// Harga jual Indodax dipakai karena itu yang dibayar saat membeli USDT.
const sources = [
  { name: "indodax", url: "https://indodax.com/api/ticker/usdtidr",
    read: (body: unknown) => z.object({ ticker: z.object({ sell: amount, server_time: fresh }) }).parse(body).ticker.sell },
  { name: "coingecko", url: "https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=idr&include_last_updated_at=true",
    read: (body: unknown) => z.object({ tether: z.object({ idr: amount, last_updated_at: fresh }) }).parse(body).tether.idr },
];

export async function fetchRate(transport: typeof fetch = fetch) {
  for (const { name, url, read } of sources) {
    try {
      const response = await transport(url, { redirect: "error", signal: AbortSignal.timeout(10_000) });
      if (response.ok) return { source: name, rate: read(await response.json()) };
    } catch { /* Lanjut ke sumber berikutnya. */ }
  }
  return null;
}

/** Satu percobaan per jam, atau per 5 menit setelah gagal atau ditahan. Kurs lama tidak pernah diganti nilai yang meragukan. */
export async function refreshRate(db: ShopDb, transport: typeof fetch = fetch) {
  if (!(await readSettings(db)).settings.autoRate) return "OFF";
  const [last] = await db.select().from(heartbeats).where(eq(heartbeats.name, "rate"));
  // Kelonggaran 1 menit supaya jadwal 5 menitan tidak melewatkan jam berikutnya.
  if (last && Date.now() - last.at.getTime() < (last.detail?.status === "OK" ? HOUR : RETRY) - 60_000) return "WAIT";

  const found = await fetchRate(transport);
  const [current] = await db.select().from(exchangeRates).where(and(eq(exchangeRates.baseCurrency, "USDT"),
    eq(exchangeRates.targetCurrency, "IDR"), lte(exchangeRates.effectiveAt, new Date()))).orderBy(desc(exchangeRates.effectiveAt), desc(exchangeRates.id)).limit(1);
  const jump = found && current ? new D(found.rate).minus(current.rate).abs().div(current.rate).times(100) : null;
  const status = !found ? "SOURCE_FAILED" : jump?.gt(maxJumpPercent) ? "HELD" : "OK";
  if (found && status === "OK") await db.insert(exchangeRates).values({ baseCurrency: "USDT", targetCurrency: "IDR", ...found, effectiveAt: new Date() });
  await beat(db, "rate", { status, ...found });
  await evaluateAlerts(db);
  return status;
}

export function startRateRefresher(db: ShopDb) {
  // Mode demo memakai kurs seed dan tidak menghubungi pihak luar.
  if (shopConfig().demo) return;
  const run = () => { refreshRate(db).catch(() => console.warn("[shop-rate] refresh failed")); };
  run();
  setInterval(run, RETRY).unref();
}
