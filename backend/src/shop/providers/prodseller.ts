import { z } from "zod";
import type { Budget } from "./budget.js";
import {
  balanceDto, catalogDto, externalId, orderDto, orderPageDto, pageDto, productDto,
  ProviderError, purchaseBody, type DigitalProductProvider, type Purchase,
} from "./contract.js";
import { SupplierHttp, type Options } from "./http.js";

export const prodUrl = "https://prodseller.com/v1";
const monetary = new Set(["price", "publicPrice", "amount", "membershipDiscount", "bulkDiscount", "discountAmount", "balance"]);

export class ProdSellerProvider implements DigitalProductProvider {
  // Dokumentasi 24-12-2026 menyebut Idempotency-Key tanpa jendela waktu maupun perilaku saat isi berbeda.
  // Hasil POST yang ambigu karena itu harus ditinjau, tidak diulang.
  readonly replaySafe = false;
  private readonly http: SupplierHttp;
  constructor(key: string, budget: Budget, transport: typeof fetch = fetch, options: Options = {}) {
    if (!key.trim()) throw new ProviderError("DISABLED");
    this.http = new SupplierHttp({ baseUrl: prodUrl, headers: { "X-API-Key": key }, monetary, blockMs: 900_000 }, budget, transport, options);
  }

  private async call<T>(path: string, schema: z.ZodType<T>, purchase?: Purchase): Promise<T> {
    return this.http.call(path, schema, purchase && { headers: { "Idempotency-Key": purchase.idempotencyKey }, body: JSON.stringify(purchaseBody(purchase)) });
  }

  async getProducts() {
    return (await this.call("/products", catalogDto)).products;
  }
  async getProductById(id: string) {
    const product = await this.call("/products/" + encodeURIComponent(externalId.parse(id)), productDto);
    if (product.id !== id) throw new ProviderError("INVALID");
    return product;
  }
  getBalance() { return this.call("/balance", balanceDto); }
  createOrder(input: Purchase) { return this.call("/orders", orderDto, input); }
  getOrders(query: z.input<typeof pageDto> = {}) {
    const { page, limit, status } = pageDto.parse(query);
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) params.set("status", status);
    return this.call("/orders?" + params, orderPageDto);
  }
  getOrderStatus(id: string) {
    return this.call("/orders/" + encodeURIComponent(externalId.parse(id)), orderDto);
  }
}
