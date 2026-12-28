import type { ShopDb } from "../database.js";
import { requestBudget } from "./budget.js";
import { ProviderError, type DigitalProductProvider, type SupplierReader } from "./contract.js";
import { demoProvider } from "./demo.js";
import { shopConfig } from "../config.js";
import { Circuit, type Options } from "./http.js";
import { ProdSellerProvider, prodUrl } from "./prodseller.js";
import { ShopBotReader, shopBotOrigin } from "./shopbot.js";
import { ZoomStoreReader, zoomStoreUrl } from "./zoomstore.js";

// The live credentials can only be used against each supplier's pinned origin.
// This composition root exposes reads only. Fulfillment uses a separate mock-only registry.
type Live = {
  name: string; baseUrl: string; credential: string; circuit: Circuit;
  // true bila jumlah stok hanya ada di endpoint detail, sehingga daftar saja tidak cukup.
  detailStock: boolean;
  open(secret: string, db: ShopDb, transport: typeof fetch, options: Options): SupplierReader;
};
export const liveCodes = ["prodseller", "shopbot", "zoomstore"] as const;
export type LiveCode = (typeof liveCodes)[number];
export const liveSuppliers: Record<LiveCode, Live> = {
  prodseller: { name: "ProdSeller", baseUrl: prodUrl, credential: "PRODSELLER_API_KEY", circuit: new Circuit(), detailStock: true,
    open: (secret, db, transport, options) => new ProdSellerProvider(secret, requestBudget(db), transport, options) },
  // Batas resmi 30 per menit. Sisa 5 untuk pemakaian kunci yang sama di luar toko.
  shopbot: { name: "Shop Bot", baseUrl: shopBotOrigin, credential: "SHOPBOT_CONNECTION_CODE", circuit: new Circuit(), detailStock: false,
    open: (secret, db, transport, options) => new ShopBotReader(secret, requestBudget(db, "shopbot-v1", 25, 60_000), transport, options) },
  // Batas resmi 20 per menit.
  zoomstore: { name: "Zoom Store", baseUrl: zoomStoreUrl, credential: "ZOOMSTORE_API_KEY", circuit: new Circuit(), detailStock: false,
    open: (secret, db, transport, options) => new ZoomStoreReader(secret, requestBudget(db, "zoomstore-v1", 15, 60_000), transport, options) },
};
export const isLive = (code: string): code is LiveCode => (liveCodes as readonly string[]).includes(code);
export const supplierConfigured = (code: string) => code === "demo" || (isLive(code) && Boolean(process.env[liveSuppliers[code].credential]?.trim()));
export const supplierCircuitOpen = (code?: string) => liveCodes.some(c => (code === undefined || c === code) && liveSuppliers[c].circuit.open);

export function demoEnabled() {
  return shopConfig().demo;
}

export function catalogClient(db: ShopDb, code: string): Pick<DigitalProductProvider, "getProducts"> {
  if (code === "demo" && demoEnabled()) return demoProvider;
  return supplierReader(db, code);
}

export function supplierReader(db: ShopDb, code: string, transport: typeof fetch = fetch): SupplierReader {
  if (!isLive(code) || !shopConfig().env.SHOP_ALLOW_SUPPLIER_READ) throw new ProviderError("DISABLED");
  const { credential, circuit, open } = liveSuppliers[code];
  const secret = process.env[credential]?.trim();
  if (!secret) throw new ProviderError("DISABLED");
  const reader = open(secret, db, transport, transport === fetch ? { retries: 2, circuit } : {});
  return { getProducts: () => reader.getProducts(), getProductById: id => reader.getProductById(id), getBalance: () => reader.getBalance() };
}
