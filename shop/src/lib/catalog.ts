import { api } from "./billing";

export type Card = { id: number; slug: string; name: string; short: string | null; thumbnail: string | null; category: { slug: string; name: string };
  tags: string[]; featured: boolean; price: string; compareAt: string | null; available: boolean; stock: number | null; variantCount: number; quickVariantId: number | null };
export type Variant = { id: number; name: string; description: string | null; duration: string | null; license: string | null; price: string; compareAt: string | null;
  available: boolean; stock: number | null; maxQuantity: number; delivery: string; requiresEmailActivation: boolean };
export type Product = Card & { description: string | null; gallery: string[]; guide: string | null; terms: string | null;
  seo: { title: string; description: string | null }; variants: Variant[]; related: Card[] };
export type Category = { slug: string; name: string; icon: string | null; image: string | null; description: string | null; count: number };
export type Page = { rows: Card[]; total: number; next: number | null };
export type Line = { variantId: number; quantity: number; seenPrice: string | null };
export type CartRow = Line & { name: string; variant: string; slug: string | null; thumbnail: string | null; price: string | null; maxQuantity: number;
  requiresEmailActivation: boolean; status: "OK" | "PRICE_CHANGED" | "LIMITED" | "OUT_OF_STOCK" | "UNAVAILABLE" };
export type Cart = { rows: CartRow[]; subtotal: string; ready: boolean };
export type Wish = Card | { id: number; unavailable: true };

/** null berarti supplier tidak menyebut jumlahnya. */
export const stockLabel = ({ available, stock }: { available: boolean; stock: number | null }) =>
  !available ? "Stok habis" : stock == null ? "Stok tersedia" : `Stok ${stock.toLocaleString("id-ID")}`;

export const sorts = { featured: "Unggulan", newest: "Terbaru", "price-asc": "Harga terendah", "price-desc": "Harga tertinggi", name: "Nama" } as const;
export type Sort = keyof typeof sorts;
export type Filter = { q: string; category: string; sort: Sort; stock: boolean; saved: boolean };

/** Filter hidup di URL supaya tombol kembali dan tautan membuka tampilan yang sama. */
export function readFilter(params: URLSearchParams): Filter {
  const sort = params.get("sort") ?? "", category = params.get("category") ?? "";
  return { q: (params.get("q") ?? "").slice(0, 120), category: /^[a-z0-9-]{1,150}$/.test(category) ? category : "",
    sort: Object.hasOwn(sorts, sort) ? sort as Sort : "featured", stock: params.get("stock") === "available", saved: params.get("saved") === "1" };
}
export function writeFilter(f: Partial<Filter>) {
  const params = new URLSearchParams();
  if (f.saved) params.set("saved", "1");
  if (f.q) params.set("q", f.q);
  if (f.category) params.set("category", f.category);
  if (f.sort && f.sort !== "featured") params.set("sort", f.sort);
  if (f.stock) params.set("stock", "available");
  return params.toString();
}

export const catalog = {
  categories: () => api<Category[]>("catalog/categories"),
  products: (filter: Filter, offset: number) => api<Page>("catalog/products?" + new URLSearchParams(writeFilter({ ...filter, saved: false }) + "&limit=24&offset=" + offset)),
  product: (slug: string) => api<Product>("catalog/products/" + encodeURIComponent(slug)),
  lookup: (productIds: number[]) => api<Wish[]>("catalog/lookup", { productIds }),
  validate: (lines: Line[]) => api<Cart>("cart/validate", { lines }),
};

const id = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;
/** Isi localStorage dianggap tidak tepercaya. Baris rusak dibuang dan jumlah dibatasi. */
export function parseLines(raw: string | null): Line[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(value)) return [];
    const seen = new Set<number>(), lines: Line[] = [];
    for (const v of value) {
      if (!v || typeof v !== "object" || !id(v.variantId) || seen.has(v.variantId) || lines.length === 50) continue;
      seen.add(v.variantId);
      lines.push({ variantId: v.variantId, quantity: id(v.quantity) ? Math.min(100, v.quantity) : 1, seenPrice: typeof v.seenPrice === "string" && /^\d{1,24}$/.test(v.seenPrice) ? v.seenPrice : null });
    }
    return lines;
  } catch { return []; }
}
export function parseIds(raw: string | null): number[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value) ? [...new Set(value.filter(id))].slice(0, 200) : [];
  } catch { return []; }
}
