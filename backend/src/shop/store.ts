import { and, eq, inArray, or, sql, ilike } from "drizzle-orm";
import { z } from "zod";
import { cartItems, shopCategories, shopProducts, variants, wishlistItems } from "../db/schema/shop.js";
import { currentRate, evaluate, isBlocked, sellable, type Source } from "./checkout.js";
import type { ShopDb } from "./database.js";
import { rupiah } from "./pricing.js";
import { readSettings } from "./settings.js";

const like = (q: string) => "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
const maxProducts = 2000;
export const catalogDto = z.object({ q: z.string().trim().max(120).default(""), category: z.string().regex(/^[a-z0-9-]{1,150}$/).optional(),
  featured: z.enum(["true", "false"]).optional(), stock: z.enum(["available"]).optional(), sort: z.enum(["featured", "newest", "price-asc", "price-desc", "name"]).default("featured"),
  offset: z.coerce.number().int().min(0).max(maxProducts).default(0), limit: z.coerce.number().int().min(1).max(48).default(24) });

/** Satu baris per varian. Harga dan proteksi memakai fungsi yang sama dengan checkout. */
async function offers(db: ShopDb, sources: Source[]) {
  const rules = await readSettings(db);
  const rates = new Map<string, Awaited<ReturnType<typeof currentRate>> | null>();
  for (const currency of new Set(sources.map(s => s.supply.currency))) {
    try { rates.set(currency, await currentRate(db, currency, rules.settings)); }
    catch (error) { if (!isBlocked(error)) throw error; rates.set(currency, null); }
  }
  const byVariant = new Map<number, Source[]>();
  for (const s of sources) byVariant.set(s.variant.id, [...(byVariant.get(s.variant.id) ?? []), s]);
  const result = [];
  for (const list of byVariant.values()) {
    // Prioritas sama dengan checkout: sumber pertama yang punya stok, lalu sumber pertama sebagai tampilan stok habis.
    const usable = (s: Source) => s.supply.inStock && s.supply.stock !== 0;
    const source = list.find(usable) ?? list[0], fx = rates.get(source.supply.currency);
    if (!fx) continue;
    try {
      const item = evaluate(source, fx, 1, rules);
      result.push({ source, available: usable(source), maxQuantity: usable(source) ? Math.min(100, source.supply.stock ?? 100) : 0, price: item.unitPrice });
    } catch (error) { if (!isBlocked(error)) throw error; }
  }
  return result;
}
type Offer = Awaited<ReturnType<typeof offers>>[number];

// Daftar field eksplisit. Modal, margin, kurs, supplier dan alasan pemblokiran tidak pernah keluar dari sini.
const publicVariant = ({ source: { variant, supply }, ...o }: Offer) => ({ id: variant.id, name: variant.name, description: variant.description, duration: variant.duration,
  license: variant.license, price: o.price, compareAt: variant.originalPrice && BigInt(variant.originalPrice) > BigInt(o.price) ? variant.originalPrice : null,
  available: o.available, stock: o.available ? supply.stock : 0, maxQuantity: o.maxQuantity, delivery: supply.deliveryType, requiresEmailActivation: supply.requiresEmailActivation });
/** Jumlah unit yang bisa dibeli. null berarti supplier tidak menyebut angkanya. Sumber yang dipakai beberapa varian dihitung sekali. */
function stockOf(list: Offer[]) {
  const supplies = [...new Map(list.filter(o => o.available).map(o => [o.source.supply.id, o.source.supply.stock])).values()];
  return supplies.some(s => s === null) ? null : supplies.reduce<number>((sum, s) => sum + s!, 0);
}
function card(list: Offer[]) {
  const sorted = [...list].sort((a, b) => a.source.variant.sortOrder - b.source.variant.sortOrder || a.source.variant.id - b.source.variant.id);
  const lowest = [...sorted].sort((a, b) => Number(b.available) - Number(a.available) || (BigInt(a.price) < BigInt(b.price) ? -1 : BigInt(a.price) > BigInt(b.price) ? 1 : 0))[0];
  const { product, category } = lowest.source, main = publicVariant(lowest);
  return { id: product.id, slug: product.slug, name: product.name, short: product.shortDescription, thumbnail: product.thumbnail, category: { slug: category.slug, name: category.name },
    tags: product.tags, featured: product.isFeatured, price: main.price, compareAt: main.compareAt, available: list.some(o => o.available), stock: stockOf(list), variantCount: list.length,
    // Varian tunggal tanpa email bisa langsung masuk keranjang dari kartu.
    quickVariantId: list.length === 1 && main.available ? main.id : null };
}
function grouped(list: Offer[]) {
  const map = new Map<number, Offer[]>();
  for (const o of list) map.set(o.source.product.id, [...(map.get(o.source.product.id) ?? []), o]);
  return [...map.values()];
}

/** Sidik harga dan stok semua yang dijual. Hanya dibandingkan di server, tidak pernah dikirim. */
export async function catalogState(db: ShopDb) {
  const list = await offers(db, await sellable(db));
  return list.map(o => [o.source.product.id, o.source.variant.id, o.price, o.source.variant.originalPrice, o.available, o.maxQuantity, o.source.supply.stock, o.source.product.visibility].join(":")).sort().join("|");
}

export async function publicCategories(db: ShopDb) {
  const list = grouped(await offers(db, await sellable(db, eq(shopProducts.visibility, "PUBLIC"))));
  const rows = await db.select({ id: shopCategories.id, slug: shopCategories.slug, name: shopCategories.name, icon: shopCategories.icon, image: shopCategories.image, description: shopCategories.description })
    .from(shopCategories).where(and(eq(shopCategories.isActive, true), sql`${shopCategories.deletedAt} is null`)).orderBy(shopCategories.sortOrder, shopCategories.name);
  return rows.map(({ id, ...c }) => ({ ...c, count: list.filter(p => p[0].source.category.id === id).length })).filter(c => c.count > 0);
}

export async function publicCatalog(db: ShopDb, input: z.input<typeof catalogDto>) {
  const { q, category, featured, stock, sort, offset, limit } = catalogDto.parse(input);
  const sources = await sellable(db, eq(shopProducts.visibility, "PUBLIC"), category ? eq(shopCategories.slug, category) : undefined, featured ? eq(shopProducts.isFeatured, featured === "true") : undefined,
    q ? or(ilike(shopProducts.name, like(q)), ilike(shopProducts.shortDescription, like(q)), ilike(shopCategories.name, like(q)), sql`${shopProducts.tags}::text ilike ${like(q)}`) : undefined);
  const list = grouped(await offers(db, sources)).slice(0, maxProducts).map(l => ({ ...card(l), at: l[0].source.product.publishedAt?.getTime() ?? 0 })).filter(p => !stock || p.available);
  const cheap = (a: { price: string }, b: { price: string }) => BigInt(a.price) < BigInt(b.price) ? -1 : BigInt(a.price) > BigInt(b.price) ? 1 : 0;
  list.sort((a, b) => (sort === "price-asc" ? cheap(a, b) : sort === "price-desc" ? cheap(b, a) : sort === "name" ? a.name.localeCompare(b.name, "id")
    : sort === "newest" ? b.at - a.at : Number(b.featured) - Number(a.featured) || Number(b.available) - Number(a.available)) || a.id - b.id);
  return { rows: list.slice(offset, offset + limit).map(({ at: _at, ...p }) => p), total: list.length, next: offset + limit < list.length ? offset + limit : null };
}

export async function publicProduct(db: ShopDb, slug: string) {
  const list = await offers(db, await sellable(db, eq(shopProducts.slug, slug)));
  if (!list.length) throw Error("NOT_FOUND");
  const { product, category } = list[0].source;
  const related = grouped(await offers(db, await sellable(db, eq(shopProducts.categoryId, category.id), eq(shopProducts.visibility, "PUBLIC"), sql`${shopProducts.id} <> ${product.id}`)));
  return { ...card(list), description: product.description, gallery: product.gallery, guide: product.guide, terms: product.termsAndConditions,
    seo: { title: product.seoTitle ?? product.name, description: product.seoDescription ?? product.shortDescription },
    variants: list.sort((a, b) => a.source.variant.sortOrder - b.source.variant.sortOrder || a.source.variant.id - b.source.variant.id).map(publicVariant),
    related: related.slice(0, 4).map(card) };
}
export async function publicLookup(db: ShopDb, productIds: number[]) {
  if (!productIds.length) return [];
  const list = grouped(await offers(db, await sellable(db, inArray(shopProducts.id, productIds)))).map(card);
  return productIds.map(id => list.find(p => p.id === id) ?? { id, unavailable: true as const });
}

const quantity = z.int().min(1).max(100), id = z.int().positive();
export const cartLine = z.strictObject({ variantId: id, quantity, seenPrice: rupiah.nullable().default(null) });
export const cartDto = z.strictObject({ lines: z.array(cartLine).max(50) }).refine(v => new Set(v.lines.map(l => l.variantId)).size === v.lines.length);
export type CartLine = z.output<typeof cartLine>;

/** Harga dan stok terbaru untuk isi keranjang. Perubahan harga ditandai dan harus disetujui pembeli. */
export async function resolveCart(db: ShopDb, lines: CartLine[]) {
  const ids = lines.map(l => l.variantId);
  const list = ids.length ? await offers(db, await sellable(db, inArray(variants.id, ids))) : [];
  const names = ids.length ? await db.select({ id: variants.id, variant: variants.name, name: shopProducts.name, slug: shopProducts.slug, thumbnail: shopProducts.thumbnail }).from(variants)
    .innerJoin(shopProducts, eq(shopProducts.id, variants.productId)).where(inArray(variants.id, ids)) : [];
  let subtotal = BigInt(0);
  const rows = lines.map(line => {
    const found = list.find(o => o.source.variant.id === line.variantId), label = names.find(n => n.id === line.variantId);
    const base = { variantId: line.variantId, quantity: line.quantity, seenPrice: line.seenPrice, name: label?.name ?? "Produk tidak tersedia", variant: label?.variant ?? "",
      slug: found ? label!.slug : null, thumbnail: label?.thumbnail ?? null };
    if (!found) return { ...base, status: "UNAVAILABLE" as const, price: null, maxQuantity: 0, requiresEmailActivation: false };
    const status = !found.available ? "OUT_OF_STOCK" as const : line.quantity > found.maxQuantity ? "LIMITED" as const
      : line.seenPrice !== null && line.seenPrice !== found.price ? "PRICE_CHANGED" as const : "OK" as const;
    if (status === "OK" || status === "PRICE_CHANGED") subtotal += BigInt(found.price) * BigInt(line.quantity);
    return { ...base, status, price: found.price, maxQuantity: found.maxQuantity, requiresEmailActivation: found.source.supply.requiresEmailActivation };
  });
  return { rows, subtotal: subtotal.toString(), ready: rows.length > 0 && rows.every(r => r.status === "OK") };
}

const stored = (db: ShopDb, userId: string) => db.select({ variantId: cartItems.productVariantId, quantity: cartItems.quantity, seenPrice: cartItems.seenPrice }).from(cartItems)
  .where(eq(cartItems.userId, userId)).orderBy(cartItems.id);
export const readCart = async (db: ShopDb, userId: string) => resolveCart(db, await stored(db, userId));
async function requireVariants(db: ShopDb, ids: number[]) {
  const rows = ids.length ? await db.select({ id: variants.id }).from(variants).where(inArray(variants.id, ids)) : [];
  return new Set(rows.map(r => r.id));
}
export async function putCart(db: ShopDb, userId: string, input: z.input<typeof cartLine>) {
  const line = cartLine.parse(input);
  if (!(await requireVariants(db, [line.variantId])).has(line.variantId)) throw Error("NOT_FOUND");
  const values = { quantity: line.quantity, seenPrice: line.seenPrice };
  await db.insert(cartItems).values({ userId, productVariantId: line.variantId, ...values })
    .onConflictDoUpdate({ target: [cartItems.userId, cartItems.productVariantId], set: values });
  return readCart(db, userId);
}
export async function removeCart(db: ShopDb, userId: string, variantIds?: number[]) {
  await db.delete(cartItems).where(and(eq(cartItems.userId, userId), variantIds ? inArray(cartItems.productVariantId, variantIds) : undefined));
  return readCart(db, userId);
}
/** Nilai terbesar menang, bukan dijumlahkan. Login berulang atau request ulang memberi hasil yang sama. */
export async function mergeCart(db: ShopDb, userId: string, input: z.input<typeof cartDto>) {
  const { lines } = cartDto.parse(input);
  const known = await requireVariants(db, lines.map(l => l.variantId));
  const values = lines.filter(l => known.has(l.variantId)).map(l => ({ userId, productVariantId: l.variantId, quantity: l.quantity, seenPrice: l.seenPrice }));
  if (values.length) await db.insert(cartItems).values(values).onConflictDoUpdate({ target: [cartItems.userId, cartItems.productVariantId],
    set: { quantity: sql`greatest(shop_cart_items.quantity, excluded.quantity)` } });
  return readCart(db, userId);
}

export const wishDto = z.strictObject({ productIds: z.array(id).max(200) });
export async function readWishlist(db: ShopDb, userId: string) {
  const rows = await db.select({ id: wishlistItems.productId }).from(wishlistItems).where(eq(wishlistItems.userId, userId)).orderBy(wishlistItems.id);
  return publicLookup(db, rows.map(r => r.id));
}
export async function addWishes(db: ShopDb, userId: string, productIds: number[]) {
  const rows = productIds.length ? await db.select({ id: shopProducts.id }).from(shopProducts).where(inArray(shopProducts.id, productIds)) : [];
  if (rows.length) await db.insert(wishlistItems).values(rows.map(r => ({ userId, productId: r.id }))).onConflictDoNothing();
  return readWishlist(db, userId);
}
export async function removeWish(db: ShopDb, userId: string, productId: number) {
  await db.delete(wishlistItems).where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.productId, productId)));
  return readWishlist(db, userId);
}
