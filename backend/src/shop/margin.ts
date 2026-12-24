import { and, eq } from "drizzle-orm";
import { orderItems, orders, payments, refunds } from "../db/schema/shop.js";
import type { ShopDb } from "./database.js";
import { realized, totalIdr } from "./pricing.js";

// IDR costs are already rounded per line at the exchange rate frozen during checkout.
export async function orderMargin(db: ShopDb, invoice: string) {
  const [order] = await db.select().from(orders).where(eq(orders.invoiceNumber, invoice));
  if (!order) return null;
  const lines = await db.select({ estimated: orderItems.estimatedCost, actual: orderItems.actualCost })
    .from(orderItems).where(eq(orderItems.orderId, order.id));
  const estimatedCost = totalIdr(lines.map(l => l.estimated));
  const actuals = lines.flatMap(l => l.actual === null ? [] : [l.actual]);
  const revenue = (BigInt(order.grandTotal) - BigInt(order.customerFee)).toString();
  const estimatedProfit = realized(revenue, estimatedCost, "1").grossProfit;
  const credits = await db.select({ amount: refunds.amount }).from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(and(eq(refunds.orderId, order.id), eq(refunds.status, "COMPLETED"), eq(payments.accepted, true)));
  const final = order.completedAt && actuals.length === lines.length
    ? realized(revenue, totalIdr(actuals), "1", order.paymentFee, totalIdr(credits.map(r => r.amount))) : null;
  return { estimatedCost, estimatedProfit, final };
}
