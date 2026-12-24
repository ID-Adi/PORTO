import Decimal from "decimal.js-light";
import type { methods } from "../../db/schema/shop.js";
import { rupiah } from "../pricing.js";

type Tariff = Pick<typeof methods.$inferSelect, "feeFlat" | "feePercentage" | "feeBearer" | "feeType" | "minimumAmount" | "maximumAmount">;
const D = Decimal.clone({ precision: 80, rounding: Decimal.ROUND_HALF_UP });

export function calculateFee(subtotal: string, discount: string, m: Tariff) {
  const base = new D(rupiah.parse(subtotal)).minus(rupiah.parse(discount));
  if (base.lt(m.minimumAmount) || base.gt(m.maximumAmount)) throw Error("LIMIT");
  const fixed = m.feeType === "PERCENTAGE" ? "0" : m.feeFlat;
  const percent = m.feeType === "FIXED" ? "0" : m.feePercentage;
  const fee = new D(base.times(percent).div(100).plus(fixed).toFixed(0, Decimal.ROUND_HALF_UP));
  const customer = m.feeBearer === "CUSTOMER" ? fee : m.feeBearer === "MERCHANT" ? new D(0)
    : new D(fee.div(2).toFixed(0, Decimal.ROUND_HALF_UP));
  const merchant = fee.minus(customer);
  if (merchant.gt(base)) throw Error("LIMIT");
  return { amount: base.toFixed(0), fee: fee.toFixed(0), customerFee: customer.toFixed(0),
    merchantFee: merchant.toFixed(0), totalAmount: base.plus(customer).toFixed(0), netAmount: base.minus(merchant).toFixed(0) };
}
