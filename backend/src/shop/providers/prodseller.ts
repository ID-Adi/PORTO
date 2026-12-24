import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import type { Budget } from "./budget.js";
import {
  balanceDto, catalogDto, externalId, orderDto, orderPageDto, pageDto, productDto,
  ProviderError, purchaseBody, type DigitalProductProvider, type Purchase,
} from "./contract.js";

export const prodUrl = "https://prodseller.com/v1";
const monetary = new Set(["price", "publicPrice", "amount", "membershipDiscount", "bulkDiscount", "discountAmount", "balance"]);

// Node 22 supplies the original JSON token. Never convert a rounded float back to money.
function parseJson(body: string): unknown {
  return JSON.parse(body, (key: string, value: unknown, context?: { source?: string }) => {
    if (monetary.has(key) && typeof value === "number") {
      if (!context?.source) throw new ProviderError("INVALID");
      return context.source;
    }
    return value;
  });
}

// Lima kegagalan beruntun menghentikan panggilan selama satu menit di proses ini. Kuota tetap dibagi lewat database.
export class Circuit {
  private failures = 0;
  private until = 0;
  constructor(private threshold = 5, private coolMs = 60_000, private now = Date.now) {}
  check() { if (this.now() < this.until) throw new ProviderError("CIRCUIT", 0, this.until - this.now()); }
  record(ok: boolean) {
    this.failures = ok ? 0 : this.failures + 1;
    if (this.failures >= this.threshold) { this.until = this.now() + this.coolMs; this.failures = this.threshold - 1; }
  }
  get open() { return this.now() < this.until; }
}
type Options = { retries?: number; circuit?: Circuit; pause?: (ms: number) => Promise<unknown> };

export class ProdSellerProvider implements DigitalProductProvider {
  // Dokumentasi 24-12-2026 menyebut Idempotency-Key tanpa jendela waktu maupun perilaku saat isi berbeda.
  // Hasil POST yang ambigu karena itu harus ditinjau, tidak diulang.
  readonly replaySafe = false;
  readonly #key: string;
  constructor(key: string, private budget: Budget, private transport: typeof fetch = fetch, private options: Options = {}) {
    if (!key.trim()) throw new ProviderError("DISABLED");
    this.#key = key;
  }

  private async call<T>(path: string, schema: z.ZodType<T>, purchase?: Purchase): Promise<T> {
    const { retries = 0, circuit, pause = sleep } = this.options;
    for (let attempt = 0; ; attempt++) {
      circuit?.check();
      try {
        const result = await this.send(path, schema, purchase);
        circuit?.record(true);
        return result;
      } catch (error) {
        const failure = error instanceof ProviderError ? error : new ProviderError("INVALID");
        const outage = failure.code === "NETWORK" || failure.status >= 500;
        circuit?.record(!outage);
        // Hanya GET yang diulang. 429 menunggu Retry-After lewat anggaran bersama.
        if (purchase || !outage || attempt >= retries) throw failure;
        await pause(Math.round(400 * 2 ** attempt * (0.5 + Math.random())));
      }
    }
  }

  private async send<T>(path: string, schema: z.ZodType<T>, purchase?: Purchase): Promise<T> {
    const body = purchase && JSON.stringify(purchaseBody(purchase));
    await this.budget.take();
    let response: Response;
    let raw: string;
    try {
      response = await this.transport(prodUrl + path, {
        method: purchase ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(12_000),
        headers: {
          "X-API-Key": this.#key, Accept: "application/json",
          ...(purchase && { "Content-Type": "application/json", "Idempotency-Key": purchase.idempotencyKey }),
        }, body,
      });
      raw = await response.text();
    } catch {
      throw new ProviderError("NETWORK");
    }
    const limited = response.status === 429;
    const seconds = Number(response.headers.get("retry-after"));
    const delay = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : 900_000;
    if (limited || response.headers.get("x-ratelimit-remaining") === "0") await this.budget.block(delay);
    if (!response.ok) throw new ProviderError("HTTP", response.status, limited ? delay : 0);
    try {
      return schema.parse(parseJson(raw));
    } catch {
      // Drop the raw error, Zod input, and any customer delivery payload.
      throw new ProviderError("INVALID");
    }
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
