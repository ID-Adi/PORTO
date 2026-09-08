"use client";

import { useEffect, useRef } from "react";

export function ReadingProgress() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const article = document.getElementById("article-content");
      if (!article || !ref.current) return;
      const bounds = article.getBoundingClientRect();
      const progress = Math.max(
        0,
        Math.min(
          1,
          (120 - bounds.top) / Math.max(1, bounds.height - innerHeight + 120),
        ),
      );
      ref.current.style.transform = `scaleX(${progress})`;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(schedule);
    const article = document.getElementById("article-content");
    if (article) observer.observe(article);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);
  return (
    <div className="experience-reading-track" aria-hidden="true">
      <div ref={ref} />
    </div>
  );
}
