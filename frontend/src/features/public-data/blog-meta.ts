export const BLOG_CATEGORIES = [
  "global",
  "saham_crypto",
  "learning",
] as const;

export type BlogCategory = (typeof BLOG_CATEGORIES)[number];

export const BLOG_CATEGORY_LABELS: Record<BlogCategory, string> = {
  global: "Global",
  saham_crypto: "Saham & Crypto",
  learning: "Learning",
};

export function isBlogCategory(value: unknown): value is BlogCategory {
  return (
    typeof value === "string" &&
    (BLOG_CATEGORIES as readonly string[]).includes(value)
  );
}

export function getBlogCategoryLabel(
  category: BlogCategory | string | null | undefined,
): string {
  return isBlogCategory(category) ? BLOG_CATEGORY_LABELS[category] : "Global";
}

const READ_TIME_RE = /^\d+\s*(?:min|mins|minute|minutes|menit)\s*read$/i;

/**
 * Pecah field `meta` (string tag dipisah koma) menjadi array tag bersih.
 * Contoh: "RAG, Qdrant, AI" -> ["RAG", "Qdrant", "AI"].
 * Toleran terhadap spasi ganda, koma di ujung, dan separator tanpa spasi.
 * Entri non-tag seperti `readTime:12 min` (ditulis publisher) dibuang supaya
 * tidak bocor ke chips, meta keywords, dan `article:tag`.
 */
export function parseBlogTags(meta: string | null | undefined): string[] {
  if (!meta) return [];
  return meta
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .filter((tag) => !/^read\s*time\s*:/i.test(tag))
    .filter((tag) => !READ_TIME_RE.test(tag));
}
