import type { ShopDb } from "../database.js";
import { requestBudget } from "./budget.js";
import { ProviderError, type DigitalProductProvider } from "./contract.js";
import { demoProvider } from "./demo.js";
import { ProdSellerProvider } from "./prodseller.js";

export function demoEnabled() {
  return (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") && process.env.SHOP_DEMO === "true";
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
  const provider = new ProdSellerProvider(process.env.PRODSELLER_API_KEY?.trim() ?? "", requestBudget(db), transport);
  return { getProducts: () => provider.getProducts(), getBalance: () => provider.getBalance() };
}
