import { seedBilling } from "../shop/billing/seed.js";
import { db } from "../db/index.js";
import { seedShop } from "../shop/seed.js";

seedShop(db).then(() => seedBilling(db)).then(() => console.log("Shop demo seeded.")).catch(() => {
  console.error("Shop seed failed. Check demo settings and migrations.");
  process.exitCode = 1;
}).finally(() => db.$client.end());
