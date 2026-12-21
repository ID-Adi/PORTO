"use client";

import { use } from "react";

import { trpc } from "@/lib/trpc";
import { BlogForm } from "@/features/admin/forms/blog-form";
import { PageHeader } from "@/features/admin/components/page-header";
import { isBlogCategory } from "@/features/public-data/blog-meta";

export default function EditBlogPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const numericId = Number(id);
  const query = trpc.blog.byId.useQuery({ id: numericId });

  return (
    <div>
      <PageHeader title="Edit post" />
      {query.isLoading ? (
        <div className="text-sm text-(--muted-foreground)">Loading…</div>
      ) : !query.data ? (
        <div className="text-sm text-(--destructive)">Post not found.</div>
      ) : (
        <BlogForm
          key={numericId}
          id={numericId}
          initial={{
            title: query.data.title,
            slug: query.data.slug,
            description: query.data.description ?? "",
            content: query.data.content ?? "",
            meta: query.data.meta ?? "",
            category: isBlogCategory(query.data.category)
              ? query.data.category
              : "global",
            coverUrl: query.data.coverUrl ?? "",
            published: query.data.published,
            publishedAt: query.data.publishedAt,
          }}
        />
      )}
    </div>
  );
}
