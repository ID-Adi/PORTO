import { and, eq, inArray } from "drizzle-orm";
import { exchangeRates, providerProducts, providers, variants } from "../db/schema/shop.js";
import { saveListing } from "./catalog.js";
import type { ShopDb } from "./database.js";
import { demoProvider } from "./providers/demo.js";
import { demoEnabled } from "./providers/index.js";
import { synchronize } from "./sync.js";

export async function seedShop(db: ShopDb) {
  if (!demoEnabled()) throw new Error("DEMO_DISABLED");
  await db.insert(providers).values({
    code: "demo", name: "Demo", currency: "USDT", baseUrl: "mock://demo", isActive: true,
  }).onConflictDoNothing();
  await db.insert(exchangeRates).values({
    baseCurrency: "USDT", targetCurrency: "IDR", source: "demo", rate: "16500",
    effectiveAt: new Date("2025-01-01T00:00:00Z"),
  }).onConflictDoNothing();
  await synchronize(db, "demo", demoProvider);
  const items = await db.select({ row: providerProducts }).from(providerProducts)
    .innerJoin(providers, eq(providers.id, providerProducts.providerId)).where(and(eq(providers.code, "demo"), inArray(providerProducts.externalProductId, ["demo-key", "demo-email"])));
  for (const { row } of items) {
    const sku = row.externalProductId.toUpperCase();
    const [prior] = await db.select().from(variants).where(eq(variants.sku, sku));
    if (prior) continue;
    await saveListing(db, {
      category: { name: "Demo", slug: "shop-demo", isActive: true },
      product: { name: "Paket Demo", slug: "shop-demo-license", isActive: true },
      variant: { name: row.name, sku, pricingType: "PERCENTAGE", markupValue: "20", sellingPrice: null, isActive: true },
      providerProductId: row.id, isActive: true,
    });
  }
}
