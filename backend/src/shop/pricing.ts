import Decimal from "decimal.js-light";
import { z } from "zod";

const D = Decimal.clone({ precision: 96, rounding: Decimal.ROUND_HALF_UP });
export const decimal = z.string().regex(/^\d{1,20}(?:\.\d{1,10})?$/);
export const rupiah = z.string().regex(/^\d{1,24}$/);
const amount = (s: string) => new D(decimal.parse(s));
const idr = (s: string) => new D(rupiah.parse(s));
const round = (n: Decimal) => n.toFixed(0, Decimal.ROUND_HALF_UP);
const ceil = (n: Decimal, step = 1) => new D(n.div(step).toFixed(0, Decimal.ROUND_UP)).times(step);

// Nama spesifikasi: FIXED = FIXED_PRICE, PERCENTAGE = PERCENTAGE_MARKUP, NOMINAL = FIXED_MARKUP.
export const pricing = z.object({
  pricingType: z.enum(["FIXED", "PERCENTAGE", "NOMINAL", "TARGET_MARGIN"]),
  markupValue: decimal, sellingPrice: rupiah.nullable(),
}).refine(v => v.pricingType !== "FIXED" || (v.sellingPrice && idr(v.sellingPrice).gt(0)))
  .refine(v => v.pricingType !== "NOMINAL" || amount(v.markupValue).isInteger())
  .refine(v => v.pricingType !== "TARGET_MARGIN" || amount(v.markupValue).lt(100));

export type Rule = z.input<typeof pricing>;
export type Costs = {
  roundingStep?: number; rateBuffer?: string;
  // Biaya yang ditanggung merchant, persen terhadap harga sesudah diskon.
  feeFlat?: string; feePercentage?: string; discount?: string; otherCost?: string;
};
const ratio = (part: Decimal, basis: Decimal) => basis.gt(0) ? part.times(100).div(basis).toFixed(4) : null;

/** Satu-satunya kalkulator harga. Simulator, impor, katalog, quote dan checkout memakai fungsi ini. */
export function price(rule: Rule, supplierPrice: string, rate: string, costs: Costs = {}) {
  pricing.parse(rule);
  const step = z.int().min(1).parse(costs.roundingStep ?? 1);
  const cost = amount(supplierPrice).times(amount(rate)).times(amount(costs.rateBuffer ?? "0").plus(100)).div(100);
  const flat = idr(costs.feeFlat ?? "0"), other = idr(costs.otherCost ?? "0"), discount = idr(costs.discount ?? "0");
  const tariff = amount(costs.feePercentage ?? "0").div(100);
  const markup = amount(rule.markupValue);
  const floor = (margin: Decimal) => {
    const divisor = new D(1).minus(tariff).minus(margin);
    if (divisor.lte(0)) throw Error("TARGET_IMPOSSIBLE");
    return discount.plus(cost.plus(flat).plus(other).div(divisor));
  };
  const raw = rule.pricingType === "FIXED" ? idr(rule.sellingPrice!)
    : rule.pricingType === "NOMINAL" ? cost.plus(markup)
    : rule.pricingType === "PERCENTAGE" ? cost.times(markup.plus(100)).div(100) : floor(markup.div(100));
  // Harga tetap adalah keputusan admin. Rekomendasi lain dibulatkan ke atas agar laba tidak turun.
  const selling = rule.pricingType === "FIXED" ? raw : ceil(raw, step);
  const net = selling.minus(discount);
  if (net.lt(0)) throw Error("DISCOUNT_TOO_LARGE");
  const fee = new D(round(net.times(tariff).plus(flat)));
  const unitCost = new D(round(cost));
  const gross = net.minus(unitCost), profit = gross.minus(fee).minus(other);
  return {
    unitPrice: selling.toFixed(0), unitCost: unitCost.toFixed(0), netPrice: net.toFixed(0), fee: fee.toFixed(0),
    grossProfit: gross.toFixed(0), netProfit: profit.toFixed(0),
    markup: ratio(gross, unitCost), grossMargin: ratio(gross, net), netMargin: ratio(profit, net),
    breakEven: ceil(floor(new D(0)), step).toFixed(0),
  };
}

export type Limits = { minimumProfit: string; minimumMargin: string };
/** Urutan aturan: produk, kategori, lalu global. Nilai kosong mewarisi tingkat berikutnya. */
export function limitsFor(global: Limits, category?: { minimumMargin: string | null }, product?: { minimumMargin: string | null; minimumProfit: string | null }): Limits {
  return { minimumMargin: product?.minimumMargin ?? category?.minimumMargin ?? global.minimumMargin,
    minimumProfit: product?.minimumProfit ?? global.minimumProfit };
}
export function protection(net: string, profit: string, limits: Limits, quantity = 1): "OK" | "LOW" | "LOSS" {
  const gain = new D(profit);
  if (gain.lt(0)) return "LOSS";
  if (gain.lt(idr(limits.minimumProfit).times(quantity))) return "LOW";
  return gain.times(100).lt(new D(net).times(limits.minimumMargin)) ? "LOW" : "OK";
}
export function increasePercent(before: string, now: string) {
  const old = amount(before);
  return old.gt(0) ? amount(now).minus(old).times(100).div(old).toFixed(4) : null;
}
export const exceeds = (before: string, now: string, limit: string) => amount(now).gt(amount(before).times(amount(limit).plus(100)).div(100));

export function quote(rule: Rule, supplierPrice: string, rate: string, quantity: number, costs: Costs = {}) {
  z.int().positive().parse(quantity);
  const one = price(rule, supplierPrice, rate, costs);
  const estimatedCost = round(amount(supplierPrice).times(amount(rate)).times(amount(costs.rateBuffer ?? "0").plus(100)).div(100).times(quantity));
  const subtotal = idr(one.unitPrice).times(quantity).toFixed(0);
  return { unitPrice: one.unitPrice, estimatedCost, subtotal, estimatedProfit: idr(subtotal).minus(estimatedCost).toFixed(0) };
}

export function toIdr(usdt: string, rate: string) { return round(amount(usdt).times(amount(rate))); }
export function realized(subtotal: string, supplierAmount: string, rate: string, fee = "0", discount = "0") {
  const actualCost = toIdr(supplierAmount, rate);
  const gross = idr(subtotal).minus(idr(discount)).minus(actualCost);
  return { actualCost, grossProfit: gross.toFixed(0), netProfit: gross.minus(idr(fee)).toFixed(0) };
}

export function totalIdr(values: string[]) {
  return values.reduce((sum, n) => sum.plus(idr(n)), new D(0)).toFixed(0);
}

/** Sisa terbesar, seri diputus oleh urutan stabil. Jumlah hasil selalu sama dengan total. */
export function allocate(total: string, weights: string[]): string[] {
  const whole = BigInt(rupiah.parse(total)), parts = weights.map(w => BigInt(rupiah.parse(w)));
  const sum = parts.reduce((a, b) => a + b, BigInt(0));
  if (!parts.length || (sum === BigInt(0) && whole > BigInt(0))) throw Error("ALLOCATION_BASIS");
  if (sum === BigInt(0)) return parts.map(() => "0");
  const base = parts.map(w => whole * w / sum);
  let left = whole - base.reduce((a, b) => a + b, BigInt(0));
  const order = parts.map((w, i) => ({ i, rest: whole * w % sum })).sort((a, b) => a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1);
  for (const { i } of order) { if (left === BigInt(0)) break; base[i]++; left--; }
  return base.map(String);
}
export const perUnit = (total: string, quantity: number) => allocate(total, Array(quantity).fill("1"));
