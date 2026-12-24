import { desc } from "drizzle-orm";
import { z } from "zod";
import { financialAudit, shopSettings } from "../db/schema/shop.js";
import type { ShopDb } from "./database.js";

const percent = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/);
const idr = z.string().regex(/^\d{1,18}$/);
export const settingsDto = z.strictObject({
  storeName: z.string().trim().min(1).max(80).default("PAWA Shop"),
  supportEmail: z.union([z.email(), z.literal("")]).default(""),
  minimumProfit: idr.default("0"), minimumMargin: percent.refine(v => Number(v) < 100).default("0"),
  maximumCostIncrease: percent.default("25"),
  roundingStep: z.int().min(1).max(1000000).default(1),
  rateBuffer: percent.default("0"), rateMaxAgeHours: z.int().min(1).max(8760).default(168),
  // Kurs diambil tiap jam. Kurs manual tetap bisa diisi kapan saja.
  autoRate: z.boolean().default(true),
  autoReprice: z.boolean().default(true),
  quoteMinutes: z.int().min(1).max(60).default(10),
  // Pemisahan orang untuk refund. Matikan hanya bila toko dioperasikan satu admin.
  refundFourEyes: z.boolean().default(false),
  settlementDays: z.int().min(0).max(60).default(3),
  alerts: z.strictObject({
    supplierBalance: z.string().regex(/^\d{1,12}(\.\d{1,6})?$/).default("20"),
    balanceDifference: z.string().regex(/^\d{1,12}(\.\d{1,6})?$/).default("0.01"),
    priceIncrease: percent.default("10"), refundRatio: percent.default("10"),
    fulfillmentMinutes: z.int().min(1).max(10080).default(30),
  }).prefault({}),
});
export type Settings = z.infer<typeof settingsDto>;

export async function readSettings(db: ShopDb) {
  const [row] = await db.select().from(shopSettings).orderBy(desc(shopSettings.id)).limit(1);
  return { version: row?.id ?? 0, updatedAt: row?.createdAt ?? null, settings: settingsDto.parse(row?.data ?? {}) };
}

export async function saveSettings(db: ShopDb, actor: string, input: { version: number; settings: z.input<typeof settingsDto> }) {
  const settings = settingsDto.parse(input.settings);
  return db.transaction(async tx => {
    // Kunci tabel pendek agar dua admin tidak saling menimpa versi yang sama.
    await tx.execute("lock table shop_settings in share row exclusive mode");
    const before = await readSettings(tx);
    if (before.version !== input.version) throw Error("VERSION_CONFLICT");
    const [row] = await tx.insert(shopSettings).values({ data: settings, actor }).returning();
    await tx.insert(financialAudit).values({ actor, action: "SETTINGS_UPDATE", entity: "settings:" + row.id,
      details: { before: before.settings, after: settings } });
    return { version: row.id, updatedAt: row.createdAt, settings };
  });
}
