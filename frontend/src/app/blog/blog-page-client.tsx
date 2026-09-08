"use client";

import { useState, useMemo, useCallback, useEffect } from "react";
import Link from "next/link";
import { Calendar, Search, X } from "lucide-react";

import { SiteShell } from "@/layout/site-shell";
import { ProgressiveImage } from "@/features/experience/progressive-image";
import { IllustrationHero } from "@/features/experience/illustration-hero";
import { IllustrationStory } from "@/features/experience/illustration-story";
import { ScrambleLabel } from "@/features/experience/scramble-label";
import { DataNotice } from "@/features/experience/data-notice";
import { Button } from "@/components/ui/button";
import { ShareMenu } from "@/components/common/share-menu";
import { BlogListSkeleton } from "@/components/skeletons/blog-list-skeleton";
import { usePublicBlogPosts } from "@/features/public-data/client";
import {
  getBlogCategoryLabel,
  parseBlogTags,
} from "@/features/public-data/blog-meta";
import type {
  BlogCategory,
  PublicBlogPost,
} from "@/features/public-data/types";
import { cn } from "@/lib/utils";
import { normalizeImageUrl } from "@/lib/image-url";
import {
  MediaExpandModal,
  type MediaExpandTarget,
} from "@/features/tools/components/media-expand-modal";

const BLOG_CATEGORY_TABS: { value: BlogCategory; label: string }[] = [
  { value: "global", label: "Global" },
  { value: "saham_crypto", label: "Saham & Crypto" },
  { value: "learning", label: "Learning" },
];

const CATEGORY_STORAGE_KEY = "porto.blog.activeCategory";

function isBlogCategory(value: string | null): value is BlogCategory {
  return BLOG_CATEGORY_TABS.some((tab) => tab.value === value);
}

function readStoredCategory(): BlogCategory {
  if (typeof window === "undefined") return "global";
  try {
    const raw = window.localStorage.getItem(CATEGORY_STORAGE_KEY);
    return isBlogCategory(raw) ? raw : "global";
  } catch {
    return "global";
  }
}

const CATEGORY_COPY: Record<
  BlogCategory,
  { description: string; empty: string }
> = {
  global: {
    description: "Tulisan teknis, catatan eksplorasi, dan artikel mendalam.",
    empty: "Belum ada artikel yang dipublikasikan.",
  },
  saham_crypto: {
    description:
      "Laporan pasar saham dan crypto dari agent cronjob berbasis data runtime.",
    empty: "Belum ada laporan Saham & Crypto yang dipublikasikan.",
  },
  learning: {
    description: "Catatan belajar, riset, dan breakdown konsep teknis.",
    empty: "Belum ada artikel learning yang dipublikasikan.",
  },
};

function filterPosts(posts: PublicBlogPost[], query: string): PublicBlogPost[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return posts;

  return posts.filter((post) => {
    const title = post.title.toLowerCase();
    const desc = (post.description ?? "").toLowerCase();
    const tags = parseBlogTags(post.meta).join(" ").toLowerCase();
    const haystack = `${title} ${desc} ${tags}`;
    return terms.every((t) => haystack.includes(t));
  });
}

export function BlogPageClient({
  initialPosts,
  initialError = false,
}: {
  // List "global" hasil fetch server (tab default) — jadi initialData React
  // Query supaya HTML awal langsung berisi daftar artikel.
  initialPosts?: PublicBlogPost[];
  initialError?: boolean;
}) {
  // null = belum terhidrasi dari localStorage (tak bisa di-init di useState
  // karena localStorage tak tersedia saat SSR → hindari hydration mismatch).
  // Query baru di-enable setelah hidrasi agar tidak fetch ganda saat kategori
  // tersimpan ≠ global.
  const [category, setCategory] = useState<BlogCategory | null>(null);
  const activeCategory = category ?? "global";

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCategory(readStoredCategory());
  }, []);

  useEffect(() => {
    if (category === null || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(CATEGORY_STORAGE_KEY, category);
    } catch {
      // ignore quota / private mode
    }
  }, [category]);

  const query = usePublicBlogPosts(activeCategory, {
    enabled: category !== null,
    initialData: activeCategory === "global" ? initialPosts : undefined,
  });
  const { data: posts, isLoading } = query;
  const failed =
    query.isError ||
    (!posts && query.fetchStatus === "paused") ||
    (!posts && activeCategory === "global" && initialError);
  const [preview, setPreview] = useState<MediaExpandTarget | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const published = useMemo(
    () => posts?.filter((p) => p.published) ?? [],
    [posts],
  );
  const filtered = useMemo(
    () => filterPosts(published, searchQuery),
    [published, searchQuery],
  );
  const copy = CATEGORY_COPY[activeCategory];
  const showSkeleton = isLoading || (!posts && category === null);

  const handleClearSearch = useCallback(() => setSearchQuery(""), []);

  return (
    <SiteShell variant="experience">
      <IllustrationStory className="page-frame experience-journal" variant="journal">
        <header className="experience-journal-header">
          <div>
            <ScrambleLabel className="experience-kicker">
              03 / THE JOURNAL
            </ScrambleLabel>
            <h1>
              Articles
              <br />
              <span>&amp; notes.</span>
            </h1>
            <p>{copy.description}</p>
          </div>
          <IllustrationHero compact />
        </header>
        <div className="experience-journal-toolbar">
          <div
            role="tablist"
            aria-label="Kategori blog"
            className="experience-tabs"
          >
            {BLOG_CATEGORY_TABS.map((tab, index) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                id={`category-${tab.value}`}
                aria-controls="blog-results"
                aria-selected={tab.value === activeCategory}
                tabIndex={tab.value === activeCategory ? 0 : -1}
                onClick={() => setCategory(tab.value)}
                onKeyDown={(event) => {
                  let next = index;
                  if (event.key === "ArrowRight")
                    next = (index + 1) % BLOG_CATEGORY_TABS.length;
                  else if (event.key === "ArrowLeft")
                    next =
                      (index + BLOG_CATEGORY_TABS.length - 1) %
                      BLOG_CATEGORY_TABS.length;
                  else if (event.key === "Home") next = 0;
                  else if (event.key === "End")
                    next = BLOG_CATEGORY_TABS.length - 1;
                  else return;
                  event.preventDefault();
                  setCategory(BLOG_CATEGORY_TABS[next].value);
                  document
                    .getElementById(
                      `category-${BLOG_CATEGORY_TABS[next].value}`,
                    )
                    ?.focus();
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="experience-search">
            <Search aria-hidden="true" />
            <input
              aria-label="Cari artikel"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Cari artikel…"
            />
            {searchQuery && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Hapus pencarian"
                onClick={handleClearSearch}
              >
                <X />
              </Button>
            )}
          </div>
        </div>
        <section
          id="blog-results"
          role="tabpanel"
          aria-labelledby={`category-${activeCategory}`}
          aria-busy={showSkeleton && !failed}
        >
          {failed && (
            <DataNotice
              title="Artikel belum dapat dimuat"
              pending={query.isFetching}
              onRetry={() => void query.refetch()}
            />
          )}
          {showSkeleton && !failed ? (
            <BlogListSkeleton />
          ) : published.length === 0 && !failed ? (
            <div className="experience-empty">
              <span>NO ENTRIES YET</span>
              <p>{copy.empty}</p>
            </div>
          ) : filtered.length === 0 && !failed ? (
            <div className="experience-empty">
              <span>NO MATCHES</span>
              <p>Tidak ada artikel yang cocok dengan “{searchQuery}”.</p>
            </div>
          ) : (
            <>
              <div className="experience-index-line">
                <span>{searchQuery ? "SEARCH RESULTS" : "LATEST ENTRIES"}</span>
                <span>{String(filtered.length).padStart(2, "0")} ARTICLES</span>
              </div>
              <div className="experience-blog-grid">
                {filtered.map((post, index) => {
                  const date = new Date(post.publishedAt ?? post.createdAt);
                  return (
                    <article
                      key={post.id}
                      data-story-beat={index === 0 ? "featured" : index % 2 ? "notes" : "archive"}
                      className={cn(
                        "experience-blog-card",
                        index === 0 && "experience-blog-featured",
                      )}
                    >
                      <button
                        type="button"
                        className="experience-cover-trigger"
                        disabled={!post.coverUrl}
                        aria-label={`Preview gambar: ${post.title}`}
                        onClick={() => {
                          if (post.coverUrl)
                            setPreview({
                              kind: "image",
                              url: normalizeImageUrl(post.coverUrl),
                              prompt: post.title,
                            });
                        }}
                      >
                        <ProgressiveImage
                          src={post.coverUrl}
                          alt={post.title}
                          aspectRatio="16 / 10"
                        />
                        <span className="experience-card-number">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                      </button>
                      <div className="experience-blog-card-copy">
                        <span className="experience-kicker">
                          {getBlogCategoryLabel(post.category)}
                        </span>
                        <Link href={`/blog/${post.slug}`}>
                          <h2>{post.title}</h2>
                          {post.description && <p>{post.description}</p>}
                        </Link>
                        <div className="experience-blog-tags">
                          {parseBlogTags(post.meta).map((tag) => (
                            <span key={tag}>{tag}</span>
                          ))}
                        </div>
                        <div className="experience-blog-card-foot">
                          <span>
                            <Calendar aria-hidden="true" />
                            {!Number.isNaN(date.getTime()) && (
                              <time dateTime={date.toISOString()}>
                                {date.toLocaleDateString("id-ID", {
                                  year: "numeric",
                                  month: "short",
                                  day: "numeric",
                                })}
                              </time>
                            )}
                          </span>
                          <ShareMenu slug={post.slug} title={post.title} />
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </section>
      </IllustrationStory>
      <MediaExpandModal
        open={!!preview}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
        target={preview}
      />
    </SiteShell>
  );
}
