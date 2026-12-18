"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { useState } from "react";
import type { PublicBlogPost } from "@/features/public-data/types";
import styles from "./journal-book.module.css";

type BookProps = {
  posts: PublicBlogPost[];
  category: string;
  description: string;
};

export function JournalBook({ posts, category, description }: BookProps) {
  const [position, setPosition] = useState(0);
  const [turn, setTurn] = useState<"next" | "previous" | null>(null);
  // A single article shares the book with its category introduction.
  const count = posts.length === 1 ? 2 : posts.length;
  const index = Math.max(0, Math.min(position, count - 1));
  const post = posts[index];
  const turning = count > 1 && turn;

  function move(direction: "next" | "previous") {
    if (turning) return;
    const delta = direction === "next" ? 1 : -1;
    setPosition((index + delta + count) % count);
    setTurn(direction);
  }

  const titlePage = (
    <div className={styles.left}>
      <span>PAWA</span>
      <strong>The<br />Journal</strong>
      <span className={styles.sun} aria-hidden />
    </div>
  );

  function articlePage(entry?: PublicBlogPost) {
    return (
      <div className={styles.right}>
        <span>{entry ? category : "Rubrik"}</span>
        <strong>{entry?.title ?? category}</strong>
        <div className={styles.excerpt}>{entry?.description || description}</div>
        {entry && <span className={styles.read}>Baca artikel <ArrowUpRight /></span>}
      </div>
    );
  }

  // The moving leaf covers the outgoing page until the spine crosses 90°.
  const previous = posts[index === 0 ? count - 1 : index - 1];
  const next = posts[index + 1 === count ? 0 : index + 1];
  const visible = turning === "previous" ? next : post;
  return (
    <div className={styles.stage} role="group" aria-label="Buku jurnal">
      <div className={styles.book}>
        {titlePage}
        {visible ? (
          <Link href={`/blog/${visible.slug}`} aria-label={`Baca artikel: ${visible.title}`}>
            {articlePage(visible)}
          </Link>
        ) : articlePage()}
        {turning && (
          <div
            className={styles.leaf}
            data-direction={turning}
            aria-hidden
            onAnimationEnd={() => setTurn(null)}
          >
            {articlePage(turning === "next" ? previous : post)}
            {titlePage}
          </div>
        )}
      </div>
      {count > 1 && (
        <div className={styles.controls}>
          <button type="button" aria-label="Halaman sebelumnya" onClick={() => move("previous")}><ArrowLeft /></button>
          <span aria-live="polite" aria-atomic="true">
            {index + 1} / {count}
            <span className="sr-only"> {post?.title ?? category}</span>
          </span>
          <button type="button" aria-label="Halaman berikutnya" onClick={() => move("next")}><ArrowRight /></button>
        </div>
      )}
    </div>
  );
}
