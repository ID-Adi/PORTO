import { eq, sql } from "drizzle-orm";
import { providerBudget } from "../../db/schema/shop.js";
import type { ShopDb } from "../database.js";
import { ProviderError } from "./contract.js";

export interface Budget {
  take(): Promise<void>;
  block(ms: number): Promise<void>;
}

export function requestBudget(db: ShopDb, scope = "prodseller-v1", limit = 300, windowMs = 900_000): Budget {
  async function update(blockMs?: number) {
    const wait = await db.transaction(async tx => {
      await tx.insert(providerBudget).values({ scope }).onConflictDoNothing();
      const [row] = await tx.select().from(providerBudget).where(eq(providerBudget.scope, scope)).for("update");
      const [{ now }] = await tx.select({
        now: sql<number>`floor(extract(epoch from clock_timestamp()) * 1000)`.mapWith(Number),
      }).from(providerBudget).where(eq(providerBudget.scope, scope));
      const until = row.blockedUntil?.getTime() ?? 0;
      const hits = row.hits.filter(t => now - t < windowMs);
      if (!blockMs) {
        if (until > now) return until - now;
        if (hits.length >= limit) return hits[0] + windowMs - now;
        hits.push(now);
      }
      await tx.update(providerBudget).set({
        hits, blockedUntil: blockMs ? new Date(Math.max(until, now + blockMs)) : null,
      }).where(eq(providerBudget.scope, scope));
      return 0;
    });
    if (wait) throw new ProviderError("HTTP", 429, wait);
  }
  return { take: () => update(), block: ms => update(ms) };
}
