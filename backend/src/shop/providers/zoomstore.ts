import Decimal from "decimal.js-light";
import { z } from "zod";
import type { Budget } from "./budget.js";
import { externalId, productDto, ProviderError, type SupplierProduct, type SupplierReader } from "./contract.js";
import { SupplierHttp, type Options } from "./http.js";

// Teks docs juga menyebut api.zooomstoore.online, tetapi alamat itu mati saat diperiksa 28-12-2026. config.js docs memakai alamat ini.
export const zoomStoreUrl = "https://api.zoomstore255.com/api/v1";
const D = Decimal.clone({ precision: 60 });
const money = z.string().regex(/^\d+(\.\d+)?(e[+-]?\d{1,2})?$/i).transform(v => new D(v).toFixed(10, Decimal.ROUND_HALF_UP));
// Banyak produk API memakai angka persis 1000000 sebagai pengganti "tidak terbatas".
const unlimited = 1_000_000;

const row = z.object({ id: externalId, name: z.string().trim().min(1), price: money.refine(v => Number(v) > 0), stock: z.int(), in_stock: z.boolean(),
  currency: z.literal("USDT").optional() });
const listDto = z.object({ products: z.array(z.unknown()) });
const balanceDto = z.object({ balance: money, currency: z.literal("USDT") });

function toProduct(raw: unknown): SupplierProduct & { inStock: boolean } {
  const p = row.parse(raw);
  // in_stock bisa false walau stock masih berisi angka. Produk seperti itu tidak bisa dibeli, jadi dianggap habis.
  const stock = !p.in_stock ? 0 : p.stock >= unlimited ? null : Math.max(0, p.stock);
  // API tidak memuat deskripsi, gambar, maupun tanda bahwa produk butuh email pembeli.
  return { ...productDto.parse({ id: p.id, name: p.name, price: p.price, delivery: { type: "instant" }, requiresEmailActivation: false, stock }), inStock: stock !== 0 };
}

/**
 * Hanya baca. Pembelian sengaja tidak ada di kelas ini: kontraknya tidak punya endpoint cek order,
 * dan Idempotency-Key hanya berlaku 24 jam.
 */
export class ZoomStoreReader implements SupplierReader {
  private readonly http: SupplierHttp;
  private list: Promise<SupplierProduct[]> | undefined;
  constructor(key: string, budget: Budget, transport: typeof fetch = fetch, options: Options = {}) {
    if (!key.trim()) throw new ProviderError("DISABLED");
    this.http = new SupplierHttp({ baseUrl: zoomStoreUrl, headers: { "X-API-Key": key }, blockMs: 60_000, monetary: new Set(["price", "balance"]) }, budget, transport, options);
  }

  async getProducts() {
    const { products } = await this.http.call("/products", listDto);
    const valid = products.flatMap(raw => { try { return [toProduct(raw)]; } catch { return []; } });
    const skipped = products.length - valid.length;
    if (skipped && !valid.length) throw new ProviderError("INVALID");
    if (skipped) console.warn(`[zoomstore] ${skipped} invalid products skipped`);
    return valid;
  }
  /** Tidak ada endpoint detail. Satu pembacaan daftar dipakai untuk semua ID selama umur objek ini. */
  async getProductById(id: string) {
    const product = (await (this.list ??= this.getProducts())).find(p => p.id === id);
    if (!product) throw new ProviderError("HTTP", 404);
    return product;
  }
  async getBalance() {
    const { balance } = await this.http.call("/balance", balanceDto);
    return { balance };
  }
}
