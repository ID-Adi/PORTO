import { siteConfig } from "@/config/site";
import { getBlogCategoryLabel } from "@/features/public-data/blog-meta";
import { getPublicBlogPosts } from "@/features/public-data/server";
import { absoluteUrl, siteUrl } from "@/lib/seo";

function cdata(value: string | null | undefined): string {
  return `<![CDATA[${(value ?? "").replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;
}

export async function GET() {
  const posts = (await getPublicBlogPosts()) ?? [];

  const items = posts
    .map(
      (post) => `
        <item>
          <title>${cdata(post.title)}</title>
          <description>${cdata(post.description)}</description>
          <link>${absoluteUrl(`/blog/${post.slug}`)}</link>
          <guid isPermaLink="true">${absoluteUrl(`/blog/${post.slug}`)}</guid>
          <category>${cdata(getBlogCategoryLabel(post.category))}</category>
          <pubDate>${new Date(post.publishedAt ?? post.createdAt).toUTCString()}</pubDate>
        </item>
      `
    )
    .join("");

  const lastBuild = posts[0]?.updatedAt ?? posts[0]?.publishedAt ?? posts[0]?.createdAt;
  const lastBuildDate = lastBuild
    ? new Date(lastBuild).toUTCString()
    : new Date().toUTCString();

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${siteConfig.name}</title>
    <description>${siteConfig.description}</description>
    <link>${siteUrl}</link>
    <language>id</language>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>
    <atom:link href="${absoluteUrl("/api/rss")}" rel="self" type="application/rss+xml" />
    ${items}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
    },
  });
}
