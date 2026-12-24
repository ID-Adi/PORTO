import type { MetadataRoute } from "next";

import { getPublicBlogPosts } from "@/features/public-data/server";
import { absoluteUrl } from "@/lib/seo";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes = [
    { path: "/" as const, priority: 1 },
    { path: "/projects" as const, priority: 0.8 },
    { path: "/skills" as const, priority: 0.8 },
    { path: "/experience" as const, priority: 0.8 },
    { path: "/contact" as const, priority: 0.7 },
    { path: "/blog" as const, priority: 0.8 },
  ];
  const blogPosts = (await getPublicBlogPosts()) ?? [];

  // `lastmod` harus mencerminkan perubahan konten nyata. `new Date()` membuat
  // semua URL "berubah" setiap build/deploy — sinyal yang diabaikan crawler.
  // Route statis dibiarkan tanpa lastModified; /blog memakai tanggal artikel
  // terbaru, detail artikel memakai tanggal publikasinya.
  const latestPostDate = blogPosts.reduce<Date | null>((latest, post) => {
    const date = new Date(post.updatedAt ?? post.publishedAt ?? post.createdAt);
    if (Number.isNaN(date.getTime())) return latest;
    return !latest || date > latest ? date : latest;
  }, null);

  return [
    ...staticRoutes.map((route) => ({
      url: absoluteUrl(route.path),
      ...(route.path === "/blog" && latestPostDate
        ? { lastModified: latestPostDate }
        : {}),
      changeFrequency: "weekly" as const,
      priority: route.priority,
    })),
    ...blogPosts.map((post) => ({
      url: absoluteUrl(`/blog/${post.slug}`),
      lastModified: new Date(post.updatedAt ?? post.publishedAt ?? post.createdAt),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];
}
