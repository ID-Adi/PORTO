import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { productProviders, providerProducts, shopCategories, shopProducts, variants } from "../db/schema/shop.js";
import type { ShopDb } from "./database.js";
import { pricing, rupiah } from "./pricing.js";

const name = z.string().trim().min(1).max(180);
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(150);
const description = z.string().max(20000).nullable().default(null);
const image = z.url({ protocol: /^https$/ }).nullable().default(null);
const sortOrder = z.int().default(0);
const active = z.boolean().default(false);
export const listing = z.object({
  category: z.object({ name, slug, description, image, sortOrder, isActive: active }),
  product: z.object({
    name, slug, description, shortDescription: description, thumbnail: image,
    termsAndConditions: description, isFeatured: z.boolean().default(false), isActive: active,
  }),
  variant: z.object({ name, sku: name, description, originalPrice: rupiah.nullable().default(null),
    sortOrder, isActive: active }).and(pricing),
  providerProductId: z.int().positive(), priority: z.int().nonnegative().default(100), isActive: active,
});

// Deliberate admin action. Never invoked by supplier synchronization.
export async function saveListing(db: ShopDb, input: z.input<typeof listing>) {
  const data = listing.parse(input);
  return db.transaction(async tx => {
    const [selected] = await tx.select().from(providerProducts).where(and(
      eq(providerProducts.id, data.providerProductId), eq(providerProducts.isActive, true), isNull(providerProducts.deletedAt),
    ));
    if (!selected) throw new Error("UNAVAILABLE");
    const publishedAt = data.product.isActive ? new Date() : null;
    const [category] = await tx.insert(shopCategories).values(data.category)
      .onConflictDoUpdate({ target: shopCategories.slug, set: data.category }).returning();
    const productData = { ...data.product, categoryId: category.id, ...(publishedAt && { publishedAt }) };
    const [product] = await tx.insert(shopProducts).values(productData)
      .onConflictDoUpdate({ target: shopProducts.slug, set: productData }).returning();
    const variantData = { ...data.variant, productId: product.id };
    const [variant] = await tx.insert(variants).values(variantData)
      .onConflictDoUpdate({ target: variants.sku, set: variantData, setWhere: eq(variants.productId, product.id) }).returning();
    if (!variant) throw new Error("SKU_CONFLICT");
    const link = { priority: data.priority, isActive: data.isActive };
    await tx.insert(productProviders).values({
      ...link, providerProductId: selected.id, productVariantId: variant.id,
    }).onConflictDoUpdate({ target: [productProviders.productVariantId, productProviders.providerProductId], set: link });
    return { variantId: variant.id, productId: product.id };
  });
}
