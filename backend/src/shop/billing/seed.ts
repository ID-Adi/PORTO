import { eq } from "drizzle-orm";
import { gateways, methods, providerProducts, providers, variants } from "../../db/schema/shop.js";
import { saveListing } from "../catalog.js";
import type { ShopDb } from "../database.js";
import { demoEnabled } from "../providers/index.js";
import { codes } from "./gateway.js";

export async function seedBilling(db: ShopDb) {
  if (!demoEnabled()) throw Error("DISABLED");
  await db.insert(gateways).values({ name: "PAWA Simulator", code: "mock", isActive: true,
    isSandbox: true, credentialReference: "SHOP_MOCK_WEBHOOK_SECRET" }).onConflictDoNothing();
  const [gateway] = await db.select().from(gateways).where(eq(gateways.code, "mock"));
  for (const [i, code] of codes.entries()) {
    await db.insert(methods).values({
      paymentGatewayId: gateway.id, name: i === 0 ? "QRIS All Payment" : code, code, isActive: true, sortOrder: i,
      category: !i ? "QRIS" : i < 6 ? "E_WALLET" : i < 11 ? "VIRTUAL_ACCOUNT" : "RETAIL",
      feeType: !i || i > 5 ? "FIXED" : i % 2 ? "PERCENTAGE" : "FIXED_AND_PERCENTAGE",
      feeFlat: !i ? "1500" : "2000", feePercentage: "1", feeBearer: !i || i > 5 ? "CUSTOMER" : i % 2 ? "SHARED" : "MERCHANT",
      minimumAmount: "1000", maximumAmount: "50000000", expirationMinutes: i > 5 ? 60 : 30,
    }).onConflictDoNothing();
  }
  const supplies = await db.select({ id: providerProducts.id, slug: providerProducts.externalProductId })
    .from(providerProducts).innerJoin(providers, eq(providers.id, providerProducts.providerId)).where(eq(providers.code, "demo"));
  const fixtures = [
    ["mono","Mono — Portfolio Template","129000"], ["forma","Forma — Dashboard UI Kit","189000"],
    ["orbit","Orbit — 3D Icon Pack","79000"], ["launch","Launch — SaaS Starter Kit","249000"],
    ["grid","Prinsip Grid & Layout","59000"], ["nara","Nara — Studio Template","149000"],
    ["line","Linea — Outline Icons","49000"], ["folio","Folio — Developer Blog","99000"],
  ];
  for (const [slug, name, sellingPrice] of fixtures) {
    const sku = "SHOP-" + slug;
    if ((await db.select().from(variants).where(eq(variants.sku, sku))).length) continue;
    const email = slug === "launch";
    await saveListing(db, {
      category: { name: "Demo", slug: "shop-demo", isActive: true }, product: { name, slug, isActive: true },
      variant: { name: email ? "Aktivasi email" : "Lisensi personal", sku, pricingType: "FIXED", markupValue: "0", sellingPrice, isActive: true },
      providerProductId: supplies.find(s => s.slug === (email ? "demo-email" : "demo-key"))!.id, isActive: true,
    });
  }
}
