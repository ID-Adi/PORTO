import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { orderItems, orders, payments, providerOrders, providers, statusHistory } from "../../db/schema/shop.js";
import type { ShopDb } from "../database.js";
import { rupiah } from "../pricing.js";
import { demoEnabled } from "../providers/index.js";

const receipt = z.object({
  invoiceNumber: z.string(), externalPaymentId: z.string().min(1), currency: z.literal("IDR"),
  amount: rupiah, fee: rupiah, paid: z.literal(true),
});
export interface LegacyReceiptVerifier {
  readonly name: string;
  verify(reference: string): Promise<z.infer<typeof receipt>>;
}

// Historical pre-0028 fixtures for the supplier regression tests. Never mounted by the application.
export class MockPayment implements LegacyReceiptVerifier {
  readonly name = "mock";
  constructor(private db: ShopDb) {}
  async verify(invoiceNumber: string) {
    if (!demoEnabled()) throw new Error("DEMO_DISABLED");
    const [order] = await this.db.select().from(orders).where(eq(orders.invoiceNumber, invoiceNumber));
    if (!order) throw new Error("NOT_FOUND");
    return receipt.parse({
      invoiceNumber, externalPaymentId: "demo-" + invoiceNumber, amount: order.grandTotal,
      fee: "0", currency: "IDR", paid: true,
    });
  }
}

export async function verifyPayment(db: ShopDb, gateway: LegacyReceiptVerifier, reference: string) {
  if (process.env.NODE_ENV !== "test") throw Error("DEMO_DISABLED");
  const result = receipt.parse(await gateway.verify(reference));
  return db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.invoiceNumber, result.invoiceNumber)).for("update");
    if (!order || order.grandTotal !== result.amount || order.currency !== result.currency) throw new Error("AMOUNT_MISMATCH");
    if (order.paymentStatus === "PAID") {
      const [same] = await tx.select({ id: payments.id }).from(payments).where(and(
        eq(payments.orderId, order.id), eq(payments.paymentGateway, gateway.name),
        eq(payments.externalPaymentId, result.externalPaymentId), eq(payments.status, "PAID"),
      ));
      if (!same) throw new Error("PAYMENT_CONFLICT");
      return;
    }
    if (order.status !== "UNPAID" || order.paymentStatus !== "UNPAID") throw new Error("INVALID_STATE");
    const lines = await tx.select({ id: orderItems.id, code: providers.code }).from(orderItems)
      .innerJoin(providerOrders, eq(providerOrders.orderItemId, orderItems.id))
      .innerJoin(providers, eq(providerOrders.providerId, providers.id))
      .where(eq(orderItems.orderId, order.id));
    if (!lines.length || (gateway.name === "mock" && (!demoEnabled() || lines.some(l => l.code !== "demo")))) {
      throw new Error("DEMO_ONLY");
    }
    const now = new Date();
    const status = order.expiredAt <= now ? "REVIEW" : "PROCESSING";
    await tx.insert(payments).values({
      orderId: order.id, accepted: true, totalAmount: result.amount, paymentGateway: gateway.name, externalPaymentId: result.externalPaymentId,
      amount: result.amount, fee: result.fee, status: "PAID", paidAt: now,
    });
    await tx.update(orders).set({ paymentStatus: "PAID", paymentFee: result.fee, status, paidAt: now })
      .where(eq(orders.id, order.id));
    await tx.insert(statusHistory).values({ orderId: order.id, previousStatus: order.status, currentStatus: status });
    const state = status === "PROCESSING" ? "READY" : "REVIEW";
    await tx.update(orderItems).set({ status: state }).where(eq(orderItems.orderId, order.id));
    await tx.update(providerOrders).set({ status: state, nextRetryAt: now })
      .where(inArray(providerOrders.orderItemId, lines.map(l => l.id)));
  });
}
