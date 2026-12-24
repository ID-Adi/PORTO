import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { mockLedger } from "../../db/schema/shop.js";
import type { ShopDb } from "../database.js";
import { demoEnabled } from "../providers/index.js";
import { mockSignature, type Payment } from "./gateway.js";
import { webhook } from "./reconcile.js";
import { decideRefund, requestRefund } from "./refunds.js";

export const scenarioDto = z.enum(["SUCCESS","PENDING","FAILED","EXPIRED","CANCELLED","REFUNDED",
  "DUPLICATE","INVALID_SIGNATURE","INVALID_AMOUNT","TIMEOUT","LATE","SUPPLIER_FAILURE","INSUFFICIENT_BALANCE"]);
export async function simulate(db: ShopDb, p: Payment, scenario: z.infer<typeof scenarioDto>, actor: string) {
  if (!demoEnabled() || p.paymentGateway !== "mock" || !p.externalPaymentId) throw Error("DISABLED");
  if (scenario === "REFUNDED") {
    const refund = await requestRefund(db, actor, { paymentId: p.id, amount: p.totalAmount!, reason: "Refund simulasi", idempotencyKey: randomUUID() });
    return decideRefund(db, actor, refund.id, { approve: true, note: "Persetujuan simulasi" });
  }
  const reference = p.merchantReference!;
  const status = ["PENDING","FAILED","EXPIRED","CANCELLED"].includes(scenario) ? scenario : "PAID";
  const amount = scenario === "INVALID_AMOUNT" ? (BigInt(p.totalAmount!) + BigInt(1)).toString() : p.totalAmount!;
  if (!["INVALID_SIGNATURE","INVALID_AMOUNT"].includes(scenario)) {
    await db.transaction(async tx => {
      const where = eq(mockLedger.reference, reference);
      const [row] = await tx.select().from(mockLedger).where(where).for("update");
      if (!row || row.paidAt || (row.status !== "PENDING" && status !== "PAID")) return;
      const paidAt = status !== "PAID" ? null : scenario === "LATE" ? new Date(row.expires.getTime() + 1) : new Date();
      await tx.update(mockLedger).set(scenario === "TIMEOUT" ? { scenario } : { scenario, paidAt, status }).where(where);
    });
  }
  const raw = JSON.stringify({ reference, eventId: randomUUID(), externalId: p.externalPaymentId,
    timestamp: Date.now(), status, amount, currency: p.currency });
  const headers = new Headers({ "x-mock-signature": scenario === "INVALID_SIGNATURE" ? "invalid" : mockSignature(raw) });
  const send = () => webhook(db, "mock", raw, headers);
  if (scenario === "DUPLICATE") return Promise.all([send(), send()]);
  return send();
}
