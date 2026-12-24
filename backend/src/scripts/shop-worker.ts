import { setTimeout as sleep } from "node:timers/promises";
import { and, desc, eq } from "drizzle-orm";
import { orders, payments } from "../db/schema/shop.js";
import { simulate } from "../shop/billing/simulator.js";
import { db } from "../db/index.js";
import { workOnce } from "../shop/fulfillment.js";
import { demoProvider } from "../shop/providers/demo.js";
import { assertShopConfig } from "../shop/config.js";
import { beat } from "../shop/admin/operations.js";
import { maintain } from "../shop/maintenance.js";
import { sweep } from "../shop/billing/reconcile.js";
import { refundNext } from "../shop/billing/refunds.js";
import { sendNext } from "../shop/billing/notices.js";

async function run() {
  // Di luar mode demo worker hanya menjalankan tugas baca, jurnal dan peringatan. Tidak ada pembelian, pembayaran atau refund.
  const { demo } = assertShopConfig();
  const invoice = process.argv[2];
  if (invoice) {
    if (!demo) throw Error("DISABLED");
    const [found] = await db.select({ p: payments }).from(payments)
      .innerJoin(orders, eq(orders.id, payments.orderId))
      .where(and(eq(orders.invoiceNumber, invoice), eq(payments.paymentGateway, "mock")))
      .orderBy(desc(payments.id)).limit(1);
    if (!found) throw Error("NOT_FOUND");
    if (found.p.status === "PENDING") await simulate(db, found.p, "SUCCESS", "cli");
  }
  let active = true;
  process.once("SIGTERM", () => { active = false; });
  process.once("SIGINT", () => { active = false; });
  let nextSweep = 0, nextMaintenance = 0;
  while (active) {
    try {
      if (Date.now() >= nextMaintenance) {
        nextMaintenance = Date.now() + 60000;
        await maintain(db);
      }
      if (Date.now() >= nextSweep) {
        if (demo) await sweep(db);
        await beat(db, "worker", { demo });
        nextSweep = Date.now() + 10000;
      }
      const tasks: Promise<boolean>[] = demo ? [workOnce(db, demoProvider), refundNext(db)] : [];
      if (process.env.SHOP_SEND_EMAILS === "true") tasks.push(sendNext(db));
      if (!(await Promise.all(tasks)).some(Boolean)) await sleep(2000);
    } catch {
      console.error("Shop worker cycle failed. Retrying.");
      await sleep(5000);
    }
  }
}
run().catch(error => {
  console.error("Shop worker stopped.", error instanceof Error && /^[A-Z_:,]+$/.test(error.message) ? error.message : "Check shop settings.");
  process.exitCode = 1;
}).finally(() => db.$client.end());
