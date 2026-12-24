import type { ShopDb } from "./database.js";
import { evaluateAlerts } from "./admin/alerts.js";
import { beat } from "./admin/operations.js";
import { postRecurring } from "./admin/recurring.js";
import { scheduledSync } from "./admin/supplier.js";
import { shopConfig } from "./config.js";
import { catchUp } from "./journal.js";
import { pollSupplier } from "./live.js";
import { liveCodes } from "./providers/index.js";

const code = (error: unknown) => error instanceof Error && /^[A-Z_0-9]+$/.test(error.message) ? error.message : "FAILED";
/** Tugas berkala. Satu tugas yang gagal tidak menahan tugas lain dan alasannya tercatat di heartbeat. */
export async function maintain(db: ShopDb) {
  const { env, demo, origin } = shopConfig();
  const failures: Record<string, string> = {};
  const run = async (name: string, work: () => Promise<unknown>) => { try { return await work(); } catch (error) { failures[name] = code(error); } };
  const journal = await run("journal", () => catchUp(db, origin)) as Awaited<ReturnType<typeof catchUp>> | undefined;
  if (journal?.failures.length) failures.journal = journal.failures.slice(0, 5).join(",");
  await run("recurring", () => postRecurring(db));
  if (env.SHOP_SCHEDULED_SYNC) {
    if (demo) await run("sync", () => scheduledSync(db, "demo", env.SHOP_SYNC_INTERVAL_MINUTES));
    else for (const supplier of liveCodes) await run("sync:" + supplier, () => pollSupplier(db, supplier, env.SHOP_SYNC_INTERVAL_MINUTES));
  }
  await run("alerts", () => evaluateAlerts(db));
  await beat(db, "maintenance", { posted: journal?.posted ?? 0, failures });
  return failures;
}
