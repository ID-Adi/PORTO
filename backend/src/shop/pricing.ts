import Decimal from "decimal.js-light";
import { z } from "zod";

const D = Decimal.clone({ precision: 96, rounding: Decimal.ROUND_HALF_UP });
export const decimal = z.string().regex(/^\d{1,20}(?:\.\d{1,10})?$/);
export const rupiah = z.string().regex(/^\d{1,24}$/);
const amount = (s: string) => new D(decimal.parse(s));
const idr = (s: string) => new D(rupiah.parse(s));
const round = (n: Decimal) => n.toFixed(0, Decimal.ROUND_HALF_UP);

export const pricing = z.object({
  pricingType: z.enum(["FIXED", "PERCENTAGE", "NOMINAL"]),
  markupValue: decimal, sellingPrice: rupiah.nullable(),
}).refine(v => v.pricingType !== "FIXED" || (v.sellingPrice && idr(v.sellingPrice).gt(0)))
  .refine(v => v.pricingType !== "NOMINAL" || amount(v.markupValue).isInteger());

export function quote(rule: z.input<typeof pricing>, price: string, rate: string, quantity: number) {
  pricing.parse(rule);
  z.int().positive().parse(quantity);
  const cost = amount(price).times(amount(rate));
  const markup = amount(rule.markupValue);
  const unitPrice = rule.pricingType === "FIXED" ? idr(rule.sellingPrice!).toFixed(0)
    : round(rule.pricingType === "NOMINAL" ? cost.plus(markup) : cost.times(markup.plus(100)).div(100));
  const estimatedCost = round(cost.times(quantity));
  const subtotal = idr(unitPrice).times(quantity).toFixed(0);
  return { unitPrice, estimatedCost, subtotal, estimatedProfit: idr(subtotal).minus(estimatedCost).toFixed(0) };
}

export function realized(subtotal: string, supplierAmount: string, rate: string, fee = "0", discount = "0") {
  const actualCost = round(amount(supplierAmount).times(amount(rate)));
  const gross = idr(subtotal).minus(idr(discount)).minus(actualCost);
  return { actualCost, grossProfit: gross.toFixed(0), netProfit: gross.minus(idr(fee)).toFixed(0) };
}

export function totalIdr(values: string[]) {
  return values.reduce((sum, n) => sum.plus(idr(n)), new D(0)).toFixed(0);
}
