import type { ShopDb } from "../database.js";
import { requestBudget } from "./budget.js";
import { ProviderError, type DigitalProductProvider } from "./contract.js";
import { demoProvider } from "./demo.js";
import { shopConfig } from "../config.js";
import { Circuit, ProdSellerProvider } from "./prodseller.js";

const circuit = new Circuit();
export const supplierCircuitOpen = () => circuit.open;

export function demoEnabled() {
  return shopConfig().demo;
}

// The live credential can only be used against the pinned ProdSeller origin.
// This composition root exposes reads only. Fulfillment uses a separate mock-only registry.
export function catalogClient(db: ShopDb, code: string): Pick<DigitalProductProvider, "getProducts"> {
  if (code === "demo" && demoEnabled()) return demoProvider;
  if (code !== "prodseller") throw new ProviderError("DISABLED");
  const reader = prodSellerReader(db);
  return { getProducts: reader.getProducts };
}

export function prodSellerReader(db: ShopDb, transport: typeof fetch = fetch) {
  if (!shopConfig().env.SHOP_ALLOW_SUPPLIER_READ) throw new ProviderError("DISABLED");
  const provider = new ProdSellerProvider(process.env.PRODSELLER_API_KEY?.trim() ?? "", requestBudget(db), transport,
    transport === fetch ? { retries: 2, circuit } : {});
  return { getProducts: () => provider.getProducts(), getProductById: (id: string) => provider.getProductById(id), getBalance: () => provider.getBalance() };
}
