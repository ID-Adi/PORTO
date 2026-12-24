import { z } from "zod";
import { decimal } from "../pricing.js";

const externalId = z.string().trim().min(1).max(200).refine(id => id !== "." && id !== "..");
const nullable = z.string().nullish();
export const productDto = z.object({
  id: externalId, name: z.string().trim().min(1), description: nullable, imageUrl: nullable,
  price: decimal, publicPrice: decimal.nullish(), sold: z.int().nonnegative().nullish(),
  delivery: z.object({ type: z.string().min(1) }), requiresEmailActivation: z.boolean(),
  stock: z.int().nonnegative().nullable().optional(), inStock: z.boolean().optional(),
});
export const catalogDto = z.object({ products: z.array(productDto.extend({ inStock: z.boolean() })) });
export const balanceDto = z.object({
  telegramId: z.int(), username: nullable, balance: decimal, membership: nullable,
});
const status = z.enum(["pending", "paid", "delivered", "failed"]);
export const orderDto = z.object({
  orderId: externalId, status, product: z.object({ id: externalId, name: z.string() }),
  quantity: z.int().positive(), amount: decimal, membershipDiscount: decimal.nullish(),
  bulkDiscount: decimal.nullish(), discountAmount: decimal.nullish(), createdAt: z.string().optional(),
  deliveredKey: nullable, deliveredKeys: z.array(z.string().min(1)).nullish(),
  activation: z.object({ emails: z.array(z.email()), eta: nullable }).nullish(),
  activationInstructions: z.array(z.json()).nullish(),
});
export const orderPageDto = z.object({
  orders: z.array(orderDto), pagination: z.object({
    page: z.int(), limit: z.int(), total: z.int(), pages: z.int(),
  }),
});
export const pageDto = z.object({
  page: z.int().positive().default(1), limit: z.int().min(1).max(200).default(50), status: status.optional(),
});
export const purchaseDto = z.object({
  productId: externalId, quantity: z.int().positive(), idempotencyKey: z.string().regex(/^[!-~]{1,100}$/),
  requiresEmailActivation: z.boolean(), emails: z.array(z.email()),
}).refine(v => v.emails.length === (v.requiresEmailActivation ? v.quantity : 0), "Invalid activation count");

export type SupplierProduct = z.infer<typeof productDto>;
export type SupplierOrder = z.infer<typeof orderDto>;
export type Purchase = z.infer<typeof purchaseDto>;
export interface DigitalProductProvider {
  // true hanya bila kontrak menjamin POST dengan kunci dan isi sama tidak membeli dua kali, tanpa batas waktu tersembunyi.
  readonly replaySafe: boolean;
  getProducts(): Promise<SupplierProduct[]>;
  getProductById(id: string): Promise<SupplierProduct>;
  getBalance(): Promise<z.infer<typeof balanceDto>>;
  createOrder(input: Purchase): Promise<SupplierOrder>;
  getOrders(query?: z.input<typeof pageDto>): Promise<z.infer<typeof orderPageDto>>;
  getOrderStatus(id: string): Promise<SupplierOrder>;
}
/** Bagian baca yang dipakai katalog, stok dan saldo. */
export interface SupplierReader extends Pick<DigitalProductProvider, "getProducts" | "getProductById"> {
  getBalance(): Promise<{ balance: string }>;
}
export function purchaseBody(input: Purchase) {
  const { productId, quantity, emails } = purchaseDto.parse(input);
  return { productId, quantity, ...(emails.length === 1 ? { email: emails[0] } : emails.length ? { emails } : {}) };
}

export class ProviderError extends Error {
  constructor(readonly code: "INVALID" | "NETWORK" | "DISABLED" | "HTTP" | "CIRCUIT" | "MAPPING" | "PRICE" | "MARGIN" | "MODE" | "UNCERTAIN",
    readonly status = 0, readonly waitMs = 0) {
    super(`SUPPLIER_${code}_${status}`);
  }
  get retryable() {
    return this.code === "NETWORK" || this.code === "CIRCUIT" || this.status === 429 || this.status >= 500;
  }
  /** Supplier mungkin sudah menerima POST. Respons 4xx adalah penolakan pasti. */
  get ambiguous() {
    return this.code === "NETWORK" || this.code === "INVALID" || this.status >= 500;
  }
}
export { externalId };
