import { setTimeout as sleep } from "node:timers/promises";
import type { z } from "zod";
import type { Budget } from "./budget.js";
import { ProviderError } from "./contract.js";

// Node 22 supplies the original JSON token. Never convert a rounded float back to money.
function parseJson(body: string, monetary: Set<string>): unknown {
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
export type Options = { retries?: number; circuit?: Circuit; pause?: (ms: number) => Promise<unknown> };
type Target = {
  baseUrl: string; headers: Record<string, string>; monetary: Set<string>;
  // Lama jeda bila supplier membatasi permintaan tanpa Retry-After.
  blockMs: number;
};
type Post = { headers: Record<string, string>; body: string };

/** Transport bersama untuk semua supplier: anggaran, timeout, retry GET, circuit breaker dan galat tanpa isi respons. */
export class SupplierHttp {
  readonly #target: Target;
  constructor(target: Target, private budget: Budget, private transport: typeof fetch = fetch, private options: Options = {}) {
    this.#target = target;
  }

  async call<T>(path: string, schema: z.ZodType<T>, post?: Post): Promise<T> {
    const { retries = 0, circuit, pause = sleep } = this.options;
    for (let attempt = 0; ; attempt++) {
      circuit?.check();
      try {
        const result = await this.send(path, schema, post);
        circuit?.record(true);
        return result;
      } catch (error) {
        const failure = error instanceof ProviderError ? error : new ProviderError("INVALID");
        const outage = failure.code === "NETWORK" || failure.status >= 500;
        circuit?.record(!outage);
        // Hanya GET yang diulang. 429 menunggu Retry-After lewat anggaran bersama.
        if (post || !outage || attempt >= retries) throw failure;
        await pause(Math.round(400 * 2 ** attempt * (0.5 + Math.random())));
      }
    }
  }

  private async send<T>(path: string, schema: z.ZodType<T>, post?: Post): Promise<T> {
    const { baseUrl, headers, monetary, blockMs } = this.#target;
    await this.budget.take();
    let response: Response;
    let raw: string;
    try {
      response = await this.transport(baseUrl + path, {
        method: post ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(12_000),
        headers: { ...headers, Accept: "application/json", ...(post && { "Content-Type": "application/json", ...post.headers }) }, body: post?.body,
      });
      raw = await response.text();
    } catch {
      throw new ProviderError("NETWORK");
    }
    const limited = response.status === 429;
    const seconds = Number(response.headers.get("retry-after"));
    const delay = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : blockMs;
    if (limited || response.headers.get("x-ratelimit-remaining") === "0") await this.budget.block(delay);
    if (!response.ok) throw new ProviderError("HTTP", response.status, limited ? delay : 0);
    try {
      return schema.parse(parseJson(raw, monetary));
    } catch {
      // Drop the raw error, Zod input, and any customer delivery payload.
      throw new ProviderError("INVALID");
    }
  }
}
