import Decimal from "decimal.js-light";
import { z } from "zod";
import type { Budget } from "./budget.js";
import { externalId, productDto, ProviderError, type SupplierProduct, type SupplierReader } from "./contract.js";
import { SupplierHttp, type Options } from "./http.js";

export const shopBotOrigin = "https://larastock.store";
const D = Decimal.clone({ precision: 60 });
// Float dari bot bisa berekor, misalnya 0.30000000000000004. Database menyimpan 10 desimal.
const money = z.string().regex(/^\d+(\.\d+)?(e[+-]?\d{1,2})?$/i).transform(v => new D(v).toFixed(10, Decimal.ROUND_HALF_UP));
const id = z.union([z.string(), z.int()]).transform(String).pipe(externalId);
const text = z.string().nullish().transform(v => v?.trim() || null);

// Deskripsi ditulis untuk Telegram, jadi sebagian memuat HTML. Hanya tag yang dikenal dan berbentuk utuh yang dibuang,
// supaya teks seperti "<email>" atau "3 < 5" tetap apa adanya.
const tag = /<(\/?)(tg-emoji|tg-spoiler|blockquote|strong|strike|span|code|pre|ins|del|em|br|hr|ul|ol|li|div|img|h[1-6]|[abiusp])((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))*)\s*\/?>/gi;
const breaks = /^(?:br|hr|p|div|li|blockquote|h[1-6])$/i;
const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };
const plain = (html: string) => html
  .replace(tag, (_, close: string, name: string) => breaks.test(name) && (close || /^[bh]r$/i.test(name)) ? "\n" : "")
  // Sekali jalan sesudah tag dibuang, supaya "&lt;b&gt;" menjadi teks dan bukan tag.
  .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, name: string) => entities[name]);
const description = z.string().nullish().transform(v => plain(v ?? "").trim() || null);

const row = z.object({
  id: id.optional(), _id: id.optional(), name_en: text, name_ar: text, desc_en: description, desc_ar: description,
  your_price: money.nullish(), store_price: money.nullish(), stock: z.union([z.int(), z.literal("unlimited")]).nullish(), is_manual: z.boolean().default(false), source: z.string().nullish(),
});
const listDto = z.object({ success: z.literal(true), products: z.array(z.unknown()) });
const balanceDto = z.object({ success: z.literal(true), balance: money });

function toProduct(raw: unknown): SupplierProduct & { inStock: boolean } {
  const p = row.parse(raw);
  // Kursi ChatGPT Business dikirim sebagai undangan ke email pembeli.
  const invitation = p.source === "chatgpt_business" || (p.id ?? p._id)?.startsWith("cgpt_") === true;
  // "unlimited" berarti tersedia tanpa angka. Stok yang tidak disebut dianggap habis supaya tidak terjual tanpa barang.
  const stock = p.stock === "unlimited" ? null : Math.max(0, p.stock ?? 0);
  return { ...productDto.parse({
    id: p.id ?? p._id, name: p.name_en ?? p.name_ar, description: p.desc_en ?? p.desc_ar,
    // your_price adalah harga khusus akun dan sering kosong. Tanpa kedua harga, baris ditolak dan tidak pernah dianggap gratis.
    price: p.your_price ?? p.store_price,
    delivery: { type: p.is_manual ? "manual" : "instant" }, requiresEmailActivation: invitation, stock,
  }), inStock: stock !== 0 };
}

/** Connection code dari bot: "conn_" lalu base64 berisi kunci dan alamat toko. Alamat di luar origin resmi ditolak. */
export function parseConnection(code: string) {
  try {
    const { k, u } = z.object({ k: z.string().trim().min(1), u: z.url() })
      .parse(JSON.parse(Buffer.from(code.trim().replace(/^conn_/, ""), "base64").toString("utf8")));
    const url = new URL(u);
    if (url.origin !== shopBotOrigin || url.username || url.password || url.search || url.hash) throw Error();
    return { key: k, baseUrl: url.href.replace(/\/+$/, "") };
  } catch {
    // Isi kode tidak boleh ikut ke pesan galat.
    throw new ProviderError("DISABLED");
  }
}

/** Hanya baca. Pembelian sengaja tidak ada di kelas ini. */
export class ShopBotReader implements SupplierReader {
  private readonly http: SupplierHttp;
  private list: Promise<SupplierProduct[]> | undefined;
  constructor(connection: string, budget: Budget, transport: typeof fetch = fetch, options: Options = {}) {
    const { key, baseUrl } = parseConnection(connection);
    this.http = new SupplierHttp({ baseUrl, headers: { Authorization: "Bearer " + key }, blockMs: 60_000,
      monetary: new Set(["your_price", "store_price", "balance"]) }, budget, transport, options);
  }

  async getProducts() {
    const { products } = await this.http.call("/products", listDto);
    const valid = products.flatMap(raw => { try { return [toProduct(raw)]; } catch { return []; } });
    const skipped = products.length - valid.length;
    if (skipped && !valid.length) throw new ProviderError("INVALID");
    // Satu baris rusak tidak menahan katalog. Produknya dianggap hilang sehingga berhenti dijual.
    if (skipped) console.warn(`[shop-bot] ${skipped} invalid products skipped`);
    return valid;
  }
  /** Daftar sudah memuat stok dan harga. Satu pembacaan dipakai untuk semua ID selama umur objek ini, jadi buat objek baru untuk tiap pemeriksaan. */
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
