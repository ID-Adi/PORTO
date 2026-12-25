import { eq } from "drizzle-orm";
import { gateways, methods, providerProducts, providers, shopCategories, shopProducts, variants } from "../../db/schema/shop.js";
import { saveListing } from "../catalog.js";
import type { ShopDb } from "../database.js";
import { demoEnabled } from "../providers/index.js";
import { dokuConfigured, dokuLiveMethods, dokuMethods } from "./doku.js";
import { codes } from "./gateway.js";
import { qiospayConfigured, qiospayMethods } from "./qiospay.js";

/** Menyiapkan baris metode live sekali. Semua metode mulai nonaktif, admin menyalakan yang sudah siap di penyedianya. */
export async function ensureLiveMethods(db: ShopDb) {
  if (qiospayConfigured("live")) {
    await db.insert(gateways).values({ name: "QiosPay My PG", code: "qiospay-live", isActive: true, isSandbox: false, priority: 5, credentialReference: "QIOSPAY_PRIVATE_KEY" }).onConflictDoNothing();
    const [qiospay] = await db.select().from(gateways).where(eq(gateways.code, "qiospay-live"));
    await db.insert(methods).values(qiospayMethods.map((m, i) => ({ ...m, paymentGatewayId: qiospay.id, isActive: false, sortOrder: i, expirationMinutes: 30 }))).onConflictDoNothing();
  }
  if (!dokuConfigured("live")) return;
  await db.insert(gateways).values({ name: "DOKU", code: "doku-live", isActive: true, isSandbox: false, priority: 10, credentialReference: "DOKU_SECRET_KEY" }).onConflictDoNothing();
  const [doku] = await db.select().from(gateways).where(eq(gateways.code, "doku-live"));
  await db.insert(methods).values(dokuLiveMethods.map((m, i) => ({ ...m, paymentGatewayId: doku.id, isActive: false, sortOrder: i, expirationMinutes: 60 }))).onConflictDoNothing();
}

export async function seedBilling(db: ShopDb) {
  if (!demoEnabled()) throw Error("DISABLED");
  await db.insert(gateways).values({ name: "PAWA Simulator", code: "mock", isActive: true,
    isSandbox: true, credentialReference: "SHOP_MOCK_WEBHOOK_SECRET" }).onConflictDoNothing();
  const [gateway] = await db.select().from(gateways).where(eq(gateways.code, "mock"));
  for (const [i, code] of codes.entries()) {
    await db.insert(methods).values({
      paymentGatewayId: gateway.id, name: i === 0 ? "QRIS All Payment" : code, code, isActive: true, sortOrder: i,
      category: !i ? "QRIS" : i < 6 ? "E_WALLET" : i < 11 ? "VIRTUAL_ACCOUNT" : code === "Transfer Bank" ? "BANK_TRANSFER" : "RETAIL",
      feeType: !i || i > 5 ? "FIXED" : i % 2 ? "PERCENTAGE" : "FIXED_AND_PERCENTAGE",
      feeFlat: !i ? "1500" : "2000", feePercentage: "1", feeBearer: !i || i > 5 ? "CUSTOMER" : i % 2 ? "SHARED" : "MERCHANT",
      minimumAmount: "1000", maximumAmount: "50000000", expirationMinutes: i > 5 ? 60 : 30,
    }).onConflictDoNothing();
  }
  // Tidak tampil di checkout sampai key sandbox diisi.
  await db.insert(gateways).values({ name: "DOKU Sandbox", code: "doku", isActive: true, isSandbox: true, priority: 10, credentialReference: "DOKU_SANDBOX_SECRET_KEY" }).onConflictDoNothing();
  const [doku] = await db.select().from(gateways).where(eq(gateways.code, "doku"));
  await db.insert(methods).values(dokuMethods.map((m, i) => ({ ...m, name: m.name + " (DOKU sandbox)", paymentGatewayId: doku.id, isActive: true, sortOrder: i, expirationMinutes: 60 }))).onConflictDoNothing();
  await db.insert(gateways).values({ name: "QiosPay Sandbox", code: "qiospay", isActive: true, isSandbox: true, priority: 20, credentialReference: "QIOSPAY_SANDBOX_SECRET" }).onConflictDoNothing();
  const [qiospay] = await db.select().from(gateways).where(eq(gateways.code, "qiospay"));
  await db.insert(methods).values(qiospayMethods.map((m, i) => ({ ...m, name: "QRIS (QiosPay sandbox)", paymentGatewayId: qiospay.id, isActive: true, sortOrder: i, expirationMinutes: 60 }))).onConflictDoNothing();
  const supplies = await db.select({ id: providerProducts.id, slug: providerProducts.externalProductId })
    .from(providerProducts).innerJoin(providers, eq(providers.id, providerProducts.providerId)).where(eq(providers.code, "demo"));
  const fixtures: [slug: string, name: string, price: string, category: string, short: string, featured?: boolean][] = [
    ["mono", "Mono — Portfolio Template", "129000", "template", "Portofolio monokrom untuk desainer dan fotografer.", true],
    ["forma", "Forma — Dashboard UI Kit", "189000", "ui-kit", "Komponen dan layar dashboard analitik untuk Figma.", true],
    ["orbit", "Orbit — 3D Icon Pack", "79000", "aset-desain", "Ikon tiga dimensi untuk halaman produk dan presentasi."],
    ["launch", "Launch — SaaS Starter Kit", "249000", "source-code", "Fondasi aplikasi SaaS dengan aktivasi melalui email.", true],
    ["grid", "Prinsip Grid & Layout", "59000", "e-book", "Panduan ringkas menyusun grid dan ritme halaman."],
    ["nara", "Nara — Studio Template", "149000", "template", "Situs studio kreatif dengan halaman proyek dan kontak."],
    ["line", "Linea — Outline Icons", "49000", "aset-desain", "Set ikon garis dengan ketebalan konsisten."],
    ["folio", "Folio — Developer Blog", "99000", "source-code", "Blog developer dengan dukungan MDX."],
  ];
  const categories: Record<string, [string, string]> = { template: ["Template", "panels"], "ui-kit": ["UI Kit", "layers"], "aset-desain": ["Aset Desain", "shapes"],
    "source-code": ["Source Code", "code"], "e-book": ["E-book", "book"] };
  for (const [index, [slug, name, sellingPrice, category, short, isFeatured = false]] of fixtures.entries()) {
    const sku = "SHOP-" + slug;
    if ((await db.select().from(variants).where(eq(variants.sku, sku))).length) continue;
    const email = slug === "launch";
    const supply = supplies.find(s => s.slug === (email ? "demo-email" : Number(sellingPrice) < 85000 ? "demo-lite" : "demo-key"))!.id;
    const listing = (variant: string, code: string, price: string, sortOrder: number) => saveListing(db, {
      category: { name: categories[category][0], slug: category, isActive: true, sortOrder: Object.keys(categories).indexOf(category) },
      product: { name, slug, shortDescription: short, description: short + "\n\nData contoh untuk pengujian. Lisensi yang dikirim bukan lisensi asli.", isFeatured, isActive: true },
      variant: { name: variant, sku: code, pricingType: "FIXED", markupValue: "0", sellingPrice: price, sortOrder, isActive: true },
      providerProductId: supply, isActive: true,
    });
    const { productId } = await listing(email ? "Aktivasi email" : "Lisensi personal", sku, sellingPrice, 0);
    if (slug === "forma") await listing("Lisensi tim", sku + "-team", "389000", 1);
    await db.update(shopProducts).set({ thumbnail: `/covers/${slug}.${slug === "orbit" ? "webp" : "svg"}`, tags: [categories[category][0]], guide: email
      ? "Buka email aktivasi, lalu ikuti petunjuk yang dikirim." : "Salin kunci lisensi dari halaman pesanan, lalu masukkan saat membuka produk.",
      termsAndConditions: "Satu lisensi untuk satu pengguna.", publishedAt: new Date(Date.now() - index * 86400000) }).where(eq(shopProducts.id, productId));
    await db.update(shopCategories).set({ icon: categories[category][1] }).where(eq(shopCategories.slug, category));
  }
}
