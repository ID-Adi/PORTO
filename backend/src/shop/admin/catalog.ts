import { and, asc, desc, eq, gt, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { exchangeRates, financialAudit, priceHistory, productProviders as links, providerProducts as supplies, providers, shopCategories, shopProducts, variants } from "../../db/schema/shop.js";
import { currentRate, isBlocked, offer, draftOffer } from "../checkout.js";
import type { ShopDb } from "../database.js";
import { decimal, limitsFor, price, pricing, protection, rupiah } from "../pricing.js";
import { readSettings } from "../settings.js";

const word = (q: string) => "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
const id = z.int().positive();
const name = z.string().trim().min(1).max(180);
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(150);
const text = (max: number) => z.string().trim().max(max).nullable();
const image = z.union([z.url({ protocol: /^https$/ }).max(500), z.string().regex(/^\/covers\/[\w-]+\.(svg|webp|png|jpg)$/)]);
const margin = z.string().regex(/^\d{1,2}(\.\d{1,4})?$/).nullable();
export const slugify = (v: string) => v.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "produk";
const audit = (tx: ShopDb, actor: string, action: string, entity: string, details: unknown) => tx.insert(financialAudit).values({ actor, action, entity, details });

export const supplyDto = z.object({ q: z.string().trim().max(120).default(""), supplier: z.string().max(40).optional(), stock: z.enum(["available", "sold-out", "unknown"]).optional(),
  imported: z.enum(["yes", "no"]).optional(), activation: z.enum(["email", "none"]).optional(), state: z.enum(["active", "missing"]).default("active"),
  sort: z.enum(["name", "price", "stock", "sync"]).default("name"), dir: z.enum(["asc", "desc"]).default("asc"),
  offset: z.coerce.number().int().min(0).max(1000000).default(0), limit: z.coerce.number().int().min(1).max(100).default(25) });
export async function supplyList(db: ShopDb, input: z.input<typeof supplyDto>) {
  const f = supplyDto.parse(input);
  const mapped = sql`exists (select 1 from shop_product_providers l where l.provider_product_id = shop_provider_products.id and l.deleted_at is null)`;
  const where = and(isNull(supplies.deletedAt), eq(supplies.isActive, f.state === "active"), f.q ? or(ilike(supplies.name, word(f.q)), ilike(supplies.externalProductId, word(f.q))) : undefined,
    f.supplier ? eq(providers.code, f.supplier) : undefined, f.imported ? (f.imported === "yes" ? mapped : sql`not ${mapped}`) : undefined,
    f.stock === "available" ? eq(supplies.inStock, true) : f.stock === "sold-out" ? eq(supplies.inStock, false) : f.stock === "unknown" ? isNull(supplies.stock) : undefined,
    f.activation ? eq(supplies.requiresEmailActivation, f.activation === "email") : undefined);
  const column = { name: supplies.name, price: supplies.price, stock: supplies.stock, sync: supplies.lastSyncAt }[f.sort];
  const rows = await db.select({ id: supplies.id, externalId: supplies.externalProductId, name: supplies.name, description: supplies.description, supplier: providers.name, supplierCode: providers.code,
    price: supplies.price, publicPrice: supplies.publicPrice, currency: supplies.currency, stock: supplies.stock, inStock: supplies.inStock, delivery: supplies.deliveryType,
    activation: supplies.requiresEmailActivation, lastSyncAt: supplies.lastSyncAt, missingSince: supplies.missingSince, imported: sql<boolean>`${mapped}`,
    total: sql<number>`count(*) over()::int` }).from(supplies).innerJoin(providers, eq(providers.id, supplies.providerId)).where(where)
    .orderBy(f.dir === "asc" ? sql`${column} asc nulls last` : sql`${column} desc nulls last`, asc(supplies.id)).limit(f.limit).offset(f.offset);
  return { rows: rows.map(({ total: _total, ...r }) => r), total: rows[0]?.total ?? 0 };
}
export async function supplyDetail(db: ShopDb, supplyId: number) {
  const [row] = await db.select({ s: supplies, supplier: providers.name }).from(supplies).innerJoin(providers, eq(providers.id, supplies.providerId)).where(eq(supplies.id, supplyId));
  if (!row) throw Error("NOT_FOUND");
  const history = await db.select({ previous: priceHistory.previousPrice, price: priceHistory.price, at: priceHistory.createdAt }).from(priceHistory)
    .where(eq(priceHistory.providerProductId, supplyId)).orderBy(desc(priceHistory.id)).limit(50);
  const mappings = await db.select({ linkId: links.id, active: links.isActive, approvedCost: links.approvedCost, variantId: variants.id, sku: variants.sku, variant: variants.name, productId: shopProducts.id, product: shopProducts.name })
    .from(links).innerJoin(variants, eq(variants.id, links.productVariantId)).innerJoin(shopProducts, eq(shopProducts.id, variants.productId)).where(and(eq(links.providerProductId, supplyId), isNull(links.deletedAt)));
  return { ...row.s, supplier: row.supplier, history, mappings };
}

export const simulateDto = z.strictObject({ supplierPrice: decimal, rate: decimal.optional(), rule: pricing, feeFlat: rupiah.optional(), feePercentage: decimal.optional(),
  discount: rupiah.optional(), otherCost: rupiah.optional(), roundingStep: z.int().min(1).max(1000000).optional(), rateBuffer: decimal.optional() });
/** Tanpa override, simulator memakai kurs, buffer dan pembulatan yang sama dengan checkout. */
export async function simulatePrice(db: ShopDb, input: z.input<typeof simulateDto>) {
  const { supplierPrice, rate, rule, ...extra } = simulateDto.parse(input);
  const { version, settings } = await readSettings(db);
  const fx = rate ? null : await currentRate(db, "USDT", settings);
  const costs = { roundingStep: settings.roundingStep, rateBuffer: settings.rateBuffer, ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined)) };
  const result = price(rule, supplierPrice, rate ?? fx!.rate, costs);
  return { ...result, rate: rate ?? fx!.rate, rateId: fx?.id ?? null, settingsVersion: version, roundingStep: costs.roundingStep, rateBuffer: costs.rateBuffer,
    protection: protection(result.netPrice, result.netProfit, limitsFor(settings)) };
}

const target = z.discriminatedUnion("type", [z.strictObject({ type: z.literal("EXISTING"), productId: id }),
  z.strictObject({ type: z.literal("NEW"), name, slug: slug.optional(), category: z.union([z.strictObject({ id }), z.strictObject({ name })]) })]);
export const importRow = z.strictObject({ providerProductId: id, target, variant: z.strictObject({ name, sku: name.max(80).optional() }), rule: pricing, publish: z.boolean().default(false) });
export const importDto = z.strictObject({ rows: z.array(importRow).min(1).max(100) }).refine(v => new Set(v.rows.map(r => r.providerProductId)).size === v.rows.length);

export async function previewImport(db: ShopDb, input: z.input<typeof importDto>) {
  const { rows } = importDto.parse(input);
  const found = await db.select().from(supplies).where(inArray(supplies.id, rows.map(r => r.providerProductId)));
  const result = [];
  for (const row of rows) {
    const supply = found.find(s => s.id === row.providerProductId);
    if (!supply) { result.push({ providerProductId: row.providerProductId, error: "NOT_FOUND" }); continue; }
    try { result.push({ providerProductId: supply.id, name: supply.name, supplierPrice: supply.price, currency: supply.currency, ...await simulatePrice(db, { supplierPrice: supply.price, rule: row.rule }) }); }
    catch (error) { result.push({ providerProductId: supply.id, name: supply.name, supplierPrice: supply.price, error: safe(error) }); }
  }
  return result;
}
const known = ["NOT_FOUND", "UNAVAILABLE", "SLUG_USED", "SKU_USED", "RATE_REQUIRED", "RATE_STALE", "TARGET_IMPOSSIBLE", "MARGIN_BLOCKED", "COST_REVIEW", "ARCHIVED", "NOT_SELLABLE", "INVALID_STATE"];
const safe = (error: unknown) => error instanceof Error && known.includes(error.message) ? error.message : error instanceof z.ZodError ? "INVALID_INPUT" : "FAILED";

/** Setiap baris punya transaksi sendiri. Mapping yang sudah ada dikembalikan apa adanya tanpa menimpa data kustom. */
export async function importProducts(db: ShopDb, actor: string, input: z.input<typeof importDto>) {
  const { rows } = importDto.parse(input);
  const result: { providerProductId: number; status: "CREATED" | "EXISTS" | "FAILED"; productId?: number; variantId?: number; error?: string }[] = [];
  for (const row of rows) {
    try {
      result.push(await db.transaction(async tx => {
        const [supply] = await tx.select().from(supplies).where(eq(supplies.id, row.providerProductId)).for("update");
        if (!supply || supply.deletedAt) throw Error("NOT_FOUND");
        const [existing] = await tx.select({ variantId: variants.id, productId: variants.productId }).from(links).innerJoin(variants, eq(variants.id, links.productVariantId))
          .where(and(eq(links.providerProductId, supply.id), isNull(links.deletedAt))).orderBy(links.id).limit(1);
        if (existing) return { providerProductId: supply.id, status: "EXISTS" as const, ...existing };
        if (!supply.isActive) throw Error("UNAVAILABLE");
        let productId: number;
        if (row.target.type === "EXISTING") {
          const [product] = await tx.select().from(shopProducts).where(eq(shopProducts.id, row.target.productId)).for("update");
          if (!product) throw Error("NOT_FOUND");
          if (product.deletedAt) throw Error("ARCHIVED");
          productId = product.id;
          if (row.publish && !product.isActive) await tx.update(shopProducts).set({ isActive: true, publishedAt: product.publishedAt ?? new Date() }).where(eq(shopProducts.id, productId));
        } else {
          let categoryId: number;
          if ("id" in row.target.category) {
            const [category] = await tx.select().from(shopCategories).where(and(eq(shopCategories.id, row.target.category.id), isNull(shopCategories.deletedAt)));
            if (!category) throw Error("NOT_FOUND");
            categoryId = category.id;
          } else {
            const wanted = row.target.category.name;
            await tx.insert(shopCategories).values({ name: wanted, slug: slugify(wanted), isActive: true }).onConflictDoNothing();
            const [category] = await tx.select().from(shopCategories).where(eq(shopCategories.slug, slugify(wanted)));
            if (category.deletedAt) throw Error("ARCHIVED");
            categoryId = category.id;
          }
          const [product] = await tx.insert(shopProducts).values({ name: row.target.name, slug: row.target.slug ?? `${slugify(row.target.name)}-${supply.id}`, categoryId,
            description: supply.description, thumbnail: supply.imageUrl?.startsWith("https://") ? supply.imageUrl : null, isActive: row.publish, publishedAt: row.publish ? new Date() : null })
            .onConflictDoNothing().returning();
          if (!product) throw Error("SLUG_USED");
          productId = product.id;
        }
        const [variant] = await tx.insert(variants).values({ productId, name: row.variant.name, sku: row.variant.sku ?? `S${supply.providerId}-${supply.id}`, ...row.rule, isActive: true }).onConflictDoNothing().returning();
        if (!variant) throw Error("SKU_USED");
        await tx.insert(links).values({ productVariantId: variant.id, providerProductId: supply.id, isActive: true, approvedCost: supply.price });
        // Publikasi hanya sah bila harga lolos proteksi yang sama dengan checkout.
        if (row.publish) {
          const { settings } = await readSettings(tx);
          const check = await simulatePrice(tx, { supplierPrice: supply.price, rule: row.rule });
          if (protection(check.netPrice, check.grossProfit, limitsFor(settings)) !== "OK") throw Error("MARGIN_BLOCKED");
        }
        await audit(tx, actor, "PRODUCT_IMPORT", "product:" + productId, { providerProductId: supply.id, variantId: variant.id, publish: row.publish });
        return { providerProductId: supply.id, status: "CREATED" as const, productId, variantId: variant.id };
      }));
    } catch (error) { result.push({ providerProductId: row.providerProductId, status: "FAILED", error: safe(error) }); }
  }
  return result;
}

export const states = ["DRAFT", "PUBLISHED", "INACTIVE", "OUT_OF_STOCK", "ARCHIVED"] as const;
const available = sql`from shop_product_variants v join shop_product_providers l on l.product_variant_id = v.id and l.is_active and l.deleted_at is null
  join shop_provider_products s on s.id = l.provider_product_id and s.is_active and s.in_stock and (s.stock is null or s.stock > 0) and s.deleted_at is null
  join shop_providers p on p.id = s.provider_id where v.product_id = shop_products.id and v.is_active and v.deleted_at is null`;
const stocked = sql<boolean>`exists (select 1 ${available})`;
/** Aturannya sama dengan toko: satu sumber per varian, dan sumber yang dipakai beberapa varian dihitung sekali. null berarti supplier tidak menyebut jumlahnya. */
const stockSql = sql<number | null>`(select case when count(*) = 0 then 0 when bool_or(u.stock is null) then null else sum(u.stock)::int end from (select distinct t.id, t.stock
  from (select distinct on (v.id) s.id, s.stock ${available} order by v.id, l.priority, p.priority, l.id) t) u)`;
const stateSql = sql<typeof states[number]>`case when ${shopProducts.deletedAt} is not null then 'ARCHIVED' when not ${shopProducts.isActive} then case when ${shopProducts.publishedAt} is null then 'DRAFT' else 'INACTIVE' end
  when ${stocked} then 'PUBLISHED' else 'OUT_OF_STOCK' end`;
export const productQuery = z.object({ q: z.string().trim().max(120).default(""), category: z.coerce.number().int().positive().optional(), state: z.enum(states).optional(),
  sort: z.enum(["newest", "name"]).default("newest"), offset: z.coerce.number().int().min(0).max(1000000).default(0) });
export async function productList(db: ShopDb, input: z.input<typeof productQuery>) {
  const f = productQuery.parse(input);
  const rows = await db.select({ id: shopProducts.id, name: shopProducts.name, slug: shopProducts.slug, thumbnail: shopProducts.thumbnail, category: shopCategories.name, featured: shopProducts.isFeatured,
    visibility: shopProducts.visibility, state: stateSql, stock: stockSql, updatedAt: shopProducts.updatedAt, variants: sql<number>`(select count(*) from shop_product_variants v where v.product_id = shop_products.id and v.deleted_at is null)::int`,
    suppliers: sql<string | null>`(select string_agg(distinct p.name, ', ') from shop_product_variants v join shop_product_providers l on l.product_variant_id = v.id
      join shop_provider_products s on s.id = l.provider_product_id join shop_providers p on p.id = s.provider_id
      where v.product_id = shop_products.id and v.deleted_at is null and l.deleted_at is null and l.is_active)`,
    total: sql<number>`count(*) over()::int` }).from(shopProducts).innerJoin(shopCategories, eq(shopCategories.id, shopProducts.categoryId))
    .where(and(f.q ? or(ilike(shopProducts.name, word(f.q)), ilike(shopProducts.slug, word(f.q))) : undefined, f.category ? eq(shopProducts.categoryId, f.category) : undefined,
      f.state ? sql`${stateSql} = ${f.state}` : isNull(shopProducts.deletedAt))).orderBy(f.sort === "name" ? asc(shopProducts.name) : desc(shopProducts.id), desc(shopProducts.id)).limit(25).offset(f.offset);
  return { rows: rows.map(({ total: _total, ...r }) => r), total: rows[0]?.total ?? 0 };
}

export const productDto = z.strictObject({ name, slug, categoryId: id, shortDescription: text(300), description: text(20000), thumbnail: image.nullable(), gallery: z.array(image).max(12),
  tags: z.array(z.string().trim().min(1).max(40)).max(20), guide: text(10000), termsAndConditions: text(20000), isFeatured: z.boolean(), visibility: z.enum(["PUBLIC", "UNLISTED"]),
  seoTitle: text(120), seoDescription: text(300), minimumMargin: margin, minimumProfit: rupiah.nullable() });
export const productPatch = productDto.partial().refine(v => Object.keys(v).length > 0);
const defaults = { shortDescription: null, description: null, thumbnail: null, gallery: [], tags: [], guide: null, termsAndConditions: null, isFeatured: false, visibility: "PUBLIC" as const,
  seoTitle: null, seoDescription: null, minimumMargin: null, minimumProfit: null };
export const productCreate = productDto.partial().required({ name: true, categoryId: true });

async function category(tx: ShopDb, categoryId: number) {
  const [row] = await tx.select().from(shopCategories).where(and(eq(shopCategories.id, categoryId), isNull(shopCategories.deletedAt))).for("share");
  if (!row) throw Error("NOT_FOUND");
}
export async function createProduct(db: ShopDb, actor: string, input: z.input<typeof productCreate>) {
  const data = productCreate.parse(input);
  return db.transaction(async tx => {
    await category(tx, data.categoryId);
    const [row] = await tx.insert(shopProducts).values({ ...defaults, ...data, slug: data.slug ?? slugify(data.name) }).onConflictDoNothing().returning();
    if (!row) throw Error("SLUG_USED");
    await audit(tx, actor, "PRODUCT_CREATE", "product:" + row.id, { name: row.name });
    return row;
  });
}
export async function updateProduct(db: ShopDb, actor: string, productId: number, input: z.input<typeof productPatch>) {
  const data = productPatch.parse(input);
  return db.transaction(async tx => {
    const [old] = await tx.select().from(shopProducts).where(eq(shopProducts.id, productId)).for("update");
    if (!old) throw Error("NOT_FOUND");
    if (old.deletedAt) throw Error("ARCHIVED");
    if (data.categoryId) await category(tx, data.categoryId);
    if (data.slug && data.slug !== old.slug) {
      const [used] = await tx.select({ id: shopProducts.id }).from(shopProducts).where(and(eq(shopProducts.slug, data.slug), ne(shopProducts.id, productId)));
      if (used) throw Error("SLUG_USED");
    }
    const [row] = await tx.update(shopProducts).set(data).where(eq(shopProducts.id, productId)).returning();
    await audit(tx, actor, "PRODUCT_UPDATE", "product:" + productId, { fields: Object.keys(data) });
    return row;
  });
}
export const stateDto = z.strictObject({ action: z.enum(["PUBLISH", "UNPUBLISH", "ARCHIVE", "RESTORE"]) });
export async function changeProductState(db: ShopDb, actor: string, productId: number, action: z.infer<typeof stateDto>["action"]) {
  return db.transaction(async tx => {
    const [old] = await tx.select().from(shopProducts).where(eq(shopProducts.id, productId)).for("update");
    if (!old) throw Error("NOT_FOUND");
    if ((action === "RESTORE") !== Boolean(old.deletedAt)) throw Error("INVALID_STATE");
    if (action === "PUBLISH") {
      const list = await tx.select({ id: variants.id }).from(variants).where(and(eq(variants.productId, productId), eq(variants.isActive, true), isNull(variants.deletedAt)));
      await tx.update(shopProducts).set({ isActive: true }).where(eq(shopProducts.id, productId));
      let ready = false, reason = "UNAVAILABLE";
      for (const v of list) {
        try { await offer(tx, v.id, 1); ready = true; break; } catch (error) { if (!isBlocked(error)) throw error; reason = error.message; }
      }
      // Transaksi dibatalkan bila tidak ada satu pun varian yang layak dijual.
      if (!ready) throw Error(reason === "UNAVAILABLE" ? "NOT_SELLABLE" : reason);
    }
    // Arsip hanya menyembunyikan. Baris tetap ada untuk histori order.
    const patch = action === "PUBLISH" ? { isActive: true, publishedAt: old.publishedAt ?? new Date() } : action === "UNPUBLISH" ? { isActive: false }
      : action === "ARCHIVE" ? { isActive: false, deletedAt: new Date() } : { deletedAt: null };
    const [row] = await tx.update(shopProducts).set(patch).where(eq(shopProducts.id, productId)).returning();
    await audit(tx, actor, "PRODUCT_" + action, "product:" + productId, null);
    return { id: row.id, isActive: row.isActive };
  });
}

export const bulkStateDto = stateDto.extend({ ids: z.array(id).min(1).max(100).refine(v => new Set(v).size === v.length) });
/** Setiap produk punya transaksi sendiri dan aturan yang sama dengan perubahan satuan. Satu yang gagal tidak menahan yang lain. */
export async function changeProductStates(db: ShopDb, actor: string, input: z.input<typeof bulkStateDto>) {
  const { ids, action } = bulkStateDto.parse(input);
  const result: { id: number; error: string | null }[] = [];
  for (const productId of ids) {
    try { await changeProductState(db, actor, productId, action); result.push({ id: productId, error: null }); }
    catch (error) { result.push({ id: productId, error: safe(error) }); }
  }
  return result;
}

export async function productDetail(db: ShopDb, productId: number) {
  const [row] = await db.select({ product: shopProducts, category: shopCategories.name, state: stateSql }).from(shopProducts).innerJoin(shopCategories, eq(shopCategories.id, shopProducts.categoryId)).where(eq(shopProducts.id, productId));
  if (!row) throw Error("NOT_FOUND");
  const list = await db.select().from(variants).where(and(eq(variants.productId, productId), isNull(variants.deletedAt))).orderBy(variants.sortOrder, variants.id);
  const items = [];
  for (const v of list) {
    const sources = await db.select({ linkId: links.id, active: links.isActive, priority: links.priority, approvedCost: links.approvedCost, supplyId: supplies.id, name: supplies.name, supplier: providers.name, price: supplies.price,
      currency: supplies.currency, stock: supplies.stock, inStock: supplies.inStock }).from(links).innerJoin(supplies, eq(supplies.id, links.providerProductId)).innerJoin(providers, eq(providers.id, supplies.providerId))
      .where(and(eq(links.productVariantId, v.id), isNull(links.deletedAt))).orderBy(links.priority, links.id);
    let selling = null, blocked: string | null = null;
    try {
      const o = await draftOffer(db, v.id);
      selling = { ...o.unit, rate: o.rate, minimumMargin: o.limits.minimumMargin, minimumProfit: o.limits.minimumProfit, override: o.override };
    } catch (error) { if (!isBlocked(error)) throw error; blocked = error.message; }
    items.push({ ...v, sources, selling, blocked });
  }
  return { ...row.product, category: row.category, state: row.state, variants: items };
}

const variantFields = { name, sku: name.max(80), description: text(5000), duration: text(60), license: text(120), originalPrice: rupiah.nullable(), sortOrder: z.int().min(0).max(9999), isActive: z.boolean() };
export const variantDto = z.strictObject({ ...variantFields, rule: pricing }).partial().refine(v => Object.keys(v).length > 0);
export const variantCreate = z.strictObject({ ...variantFields, rule: pricing }).partial().required({ name: true, sku: true, rule: true }).extend({ providerProductId: id });
export async function createVariant(db: ShopDb, actor: string, productId: number, input: z.input<typeof variantCreate>) {
  const { rule, providerProductId, ...data } = variantCreate.parse(input);
  return db.transaction(async tx => {
    const [product] = await tx.select().from(shopProducts).where(and(eq(shopProducts.id, productId), isNull(shopProducts.deletedAt))).for("update");
    const [supply] = await tx.select().from(supplies).where(and(eq(supplies.id, providerProductId), eq(supplies.isActive, true), isNull(supplies.deletedAt)));
    if (!product || !supply) throw Error("NOT_FOUND");
    const [row] = await tx.insert(variants).values({ isActive: true, ...data, ...rule, productId }).onConflictDoNothing().returning();
    if (!row) throw Error("SKU_USED");
    await tx.insert(links).values({ productVariantId: row.id, providerProductId, isActive: true, approvedCost: supply.price });
    await audit(tx, actor, "VARIANT_CREATE", "variant:" + row.id, { productId, providerProductId });
    return row;
  });
}
export async function updateVariant(db: ShopDb, actor: string, variantId: number, input: z.input<typeof variantDto>) {
  const { rule, ...data } = variantDto.parse(input);
  return db.transaction(async tx => {
    const [old] = await tx.select().from(variants).where(and(eq(variants.id, variantId), isNull(variants.deletedAt))).for("update");
    if (!old) throw Error("NOT_FOUND");
    if (data.sku && data.sku !== old.sku) {
      const [used] = await tx.select({ id: variants.id }).from(variants).where(eq(variants.sku, data.sku));
      if (used) throw Error("SKU_USED");
    }
    const [row] = await tx.update(variants).set({ ...data, ...rule }).where(eq(variants.id, variantId)).returning();
    await audit(tx, actor, "VARIANT_UPDATE", "variant:" + variantId, { previous: { pricingType: old.pricingType, markupValue: old.markupValue, sellingPrice: old.sellingPrice, isActive: old.isActive }, ...data, ...rule });
    return row;
  });
}
export const overrideDto = z.strictObject({ hours: z.int().min(0).max(720), reason: z.string().trim().min(5).max(300) });
/** Membuka penjualan di bawah batas laba untuk sementara. hours 0 mencabutnya. */
export async function overrideVariant(db: ShopDb, actor: string, variantId: number, input: z.infer<typeof overrideDto>) {
  const { hours, reason } = overrideDto.parse(input);
  return db.transaction(async tx => {
    const overrideUntil = hours ? new Date(Date.now() + hours * 3600000) : null;
    const [row] = await tx.update(variants).set({ overrideUntil, overrideReason: reason, overrideBy: actor }).where(and(eq(variants.id, variantId), isNull(variants.deletedAt))).returning();
    if (!row) throw Error("NOT_FOUND");
    await audit(tx, actor, hours ? "PRICE_OVERRIDE" : "PRICE_OVERRIDE_END", "variant:" + variantId, { overrideUntil, reason });
    return { id: row.id, overrideUntil };
  });
}
/** Menerima harga supplier sekarang sebagai dasar baru setelah kenaikan di atas batas. */
export async function approveCost(db: ShopDb, actor: string, linkId: number) {
  return db.transaction(async tx => {
    const [row] = await tx.select({ link: links, price: supplies.price }).from(links).innerJoin(supplies, eq(supplies.id, links.providerProductId)).where(eq(links.id, linkId)).for("update", { of: links });
    if (!row) throw Error("NOT_FOUND");
    await tx.update(links).set({ approvedCost: row.price }).where(eq(links.id, linkId));
    await audit(tx, actor, "COST_APPROVE", "link:" + linkId, { previous: row.link.approvedCost, approved: row.price });
    return { id: linkId, approvedCost: row.price };
  });
}

export const categoryDto = z.strictObject({ name, slug, description: text(2000), image: image.nullable(), icon: text(40), sortOrder: z.int().min(0).max(9999), isActive: z.boolean(), minimumMargin: margin });
export const categoryCreate = categoryDto.partial().required({ name: true });
export const categoryPatch = categoryDto.partial().refine(v => Object.keys(v).length > 0);
export const categoryList = (db: ShopDb) => db.select({ id: shopCategories.id, name: shopCategories.name, slug: shopCategories.slug, description: shopCategories.description, image: shopCategories.image, icon: shopCategories.icon,
  sortOrder: shopCategories.sortOrder, isActive: shopCategories.isActive, minimumMargin: shopCategories.minimumMargin, archivedAt: shopCategories.deletedAt,
  products: sql<number>`(select count(*) from shop_products p where p.category_id = shop_categories.id and p.deleted_at is null)::int` }).from(shopCategories).orderBy(sql`${shopCategories.deletedAt} is not null`, shopCategories.sortOrder, shopCategories.name).limit(500);
export async function saveCategory(db: ShopDb, actor: string, categoryId: number | null, input: z.input<typeof categoryPatch>) {
  return db.transaction(async tx => {
    const data = categoryId ? categoryPatch.parse(input) : categoryCreate.parse(input);
    const wanted = data.slug ?? (categoryId ? undefined : slugify(data.name!));
    if (wanted) {
      const [used] = await tx.select({ id: shopCategories.id }).from(shopCategories).where(and(eq(shopCategories.slug, wanted), categoryId ? ne(shopCategories.id, categoryId) : undefined));
      if (used) throw Error("SLUG_USED");
    }
    const [row] = categoryId ? await tx.update(shopCategories).set(data).where(and(eq(shopCategories.id, categoryId), isNull(shopCategories.deletedAt))).returning()
      : await tx.insert(shopCategories).values({ isActive: true, ...data, name: data.name!, slug: wanted! }).onConflictDoNothing().returning();
    if (!row) throw Error(categoryId ? "NOT_FOUND" : "SLUG_USED");
    await audit(tx, actor, categoryId ? "CATEGORY_UPDATE" : "CATEGORY_CREATE", "category:" + row.id, data);
    return row;
  });
}
export async function archiveCategory(db: ShopDb, actor: string, categoryId: number) {
  return db.transaction(async tx => {
    const [row] = await tx.select().from(shopCategories).where(and(eq(shopCategories.id, categoryId), isNull(shopCategories.deletedAt))).for("update");
    if (!row) throw Error("NOT_FOUND");
    const [used] = await tx.select({ id: shopProducts.id }).from(shopProducts).where(and(eq(shopProducts.categoryId, categoryId), isNull(shopProducts.deletedAt))).limit(1);
    if (used) throw Error("CATEGORY_USED");
    await tx.update(shopCategories).set({ deletedAt: new Date(), isActive: false }).where(eq(shopCategories.id, categoryId));
    await audit(tx, actor, "CATEGORY_ARCHIVE", "category:" + categoryId, null);
    return { id: categoryId };
  });
}

export const rateHistory = (db: ShopDb, before?: number) => db.select().from(exchangeRates).where(before ? sql`${exchangeRates.id} < ${before}` : gt(exchangeRates.id, 0)).orderBy(desc(exchangeRates.effectiveAt), desc(exchangeRates.id)).limit(50);
