import "server-only";

import { BACKEND_URL } from "@/lib/backend-url";

import type { BlogCategory, PublicBlogPost, PublicHomeData } from "./types";
import { fetchWithDeadline } from "./fetch-with-deadline";

export type PublicDataResult<T> =
  { ok: true; data: T } | { ok: false; data: null };

async function readPublicData<T>(path: string): Promise<PublicDataResult<T>> {
  try {
    const data = await fetchWithDeadline<T>(
      `${BACKEND_URL.replace(/\/$/, "")}/api/public/${path}`,
      {
        timeout: 2500,
        init: { next: { revalidate: 60 } } as RequestInit,
      },
    );
    return { ok: true, data };
  } catch {
    return { ok: false, data: null };
  }
}

export function readPublicHome() {
  return readPublicData<PublicHomeData>("home");
}
export function readPublicBlogPost(slug: string) {
  return readPublicData<PublicBlogPost | null>(
    `blog/${encodeURIComponent(slug)}`,
  );
}
export function readPublicBlogPosts(category: BlogCategory = "global") {
  return readPublicData<PublicBlogPost[]>(`blog?category=${category}`);
}

/**
 * Fetch data publik langsung dari backend Hono (server-side).
 * Dipakai di Server Components / generateMetadata, di mana hook React-Query
 * (`usePublicBlogPost`) tidak tersedia. ISR 60 detik mengikuti pola route
 * `app/api/public/[...path]`.
 */
async function fetchPublicData<T>(path: string): Promise<T | null> {
  const result = await readPublicData<T>(path);
  return result.ok ? result.data : null;
}

export function getPublicBlogPost(slug: string) {
  return fetchPublicData<PublicBlogPost>(`blog/${encodeURIComponent(slug)}`);
}

export function getPublicBlogPosts(category?: BlogCategory) {
  return fetchPublicData<PublicBlogPost[]>(
    category ? `blog?category=${category}` : "blog",
  );
}
