import { and, asc, count, eq, ilike, isNull, or } from "drizzle-orm";
import { providerProducts as products, providers } from "../../db/schema/shop.js";
import type { ShopDb } from "../database.js";
import { ProviderError } from "../providers/contract.js";
import { prodSellerReader } from "../providers/index.js";
import { prodUrl } from "../providers/prodseller.js";
import { synchronize } from "../sync.js";

const code = "prodseller";
const current = and(eq(providers.code, code), isNull(providers.deletedAt));

export async function configureProdSeller(db: ShopDb, active: boolean) {
  const [updated] = await db.insert(providers).values({
    name: "ProdSeller", code, currency: "USDT", baseUrl: prodUrl,
    credentialReference: "PRODSELLER_API_KEY", isActive: active,
  }).onConflictDoUpdate({ target: providers.code, set: { isActive: active },
    setWhere: isNull(providers.deletedAt) }).returning({ active: providers.isActive });
  if (!updated) throw new ProviderError("DISABLED");
  return updated;
}

// Dashboard refreshes read only our local snapshot, never the remote API.
export async function supplierSnapshot(db: ShopDb, q: string, offset: number) {
  const [supplier] = await db.select({ id: providers.id, active: providers.isActive, sync: providers.lastSyncAt })
    .from(providers).where(current);
  const word = "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
  const filter = and(eq(products.providerId, supplier?.id ?? -1), eq(products.isActive, true),
    isNull(products.deletedAt), q ? or(ilike(products.name, word), ilike(products.externalProductId, word)) : undefined);
  const [{ total }] = await db.select({ total: count() }).from(products).where(filter);
  const rows = await db.select({ id: products.externalProductId, name: products.name, price: products.price,
    inStock: products.inStock, stock: products.stock, activation: products.requiresEmailActivation })
    .from(products).where(filter).orderBy(asc(products.name), asc(products.id)).limit(15).offset(offset);
  return { configured: Boolean(process.env.PRODSELLER_API_KEY?.trim()), active: supplier?.active ?? false,
    sync: supplier?.sync?.toISOString() ?? null, total, rows };
}

export async function readSupplier(db: ShopDb, action: "balance" | "sync", transport: typeof fetch) {
  const [supplier] = await db.select({ active: providers.isActive }).from(providers).where(current);
  if (!supplier?.active) throw new ProviderError("DISABLED");
  const api = prodSellerReader(db, transport);
  if (action === "sync") return synchronize(db, code, api);
  const { balance } = await api.getBalance();
  return { balance, checkedAt: new Date().toISOString() };
}
