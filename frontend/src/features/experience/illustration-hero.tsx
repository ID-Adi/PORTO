"use client";

import { useEffect, useRef } from "react";
import { ProgressiveImage } from "./progressive-image";

type Connection = EventTarget & { saveData?: boolean; effectiveType?: string };

export function IllustrationHero({ compact = false }: { compact?: boolean }) {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const finePointer = matchMedia(
      "(min-width: 768px) and (hover: hover) and (pointer: fine)",
    );
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: Connection })
      .connection;
    let visible = false;
    let active = false;
    let frame = 0;
    let pointerX = 0;
    let pointerY = 0;

    const reset = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      pointerX = 0;
      pointerY = 0;
      for (const name of ["tilt-x", "tilt-y", "move-x", "move-y"])
        element.style.removeProperty(`--illustration-${name}`);
    };
    const draw = () => {
      frame = 0;
      if (!active) return;
      element.style.setProperty(
        "--illustration-tilt-x",
        `${-pointerY * 2.5}deg`,
      );
      element.style.setProperty(
        "--illustration-tilt-y",
        `${pointerX * 2.5}deg`,
      );
      element.style.setProperty("--illustration-move-x", `${pointerX * 5}px`);
      element.style.setProperty("--illustration-move-y", `${pointerY * 5}px`);
    };
    const schedule = () => {
      if (active && !frame) frame = requestAnimationFrame(draw);
    };
    const refresh = () => {
      const motionAllowed =
        visible &&
        !document.hidden &&
        !reduced.matches &&
        navigator.onLine &&
        !connection?.saveData &&
        !["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? "");
      active = motionAllowed && finePointer.matches;
      element.dataset.illustrationMotion = active ? "active" : "static";
      if (active) schedule();
      else reset();
    };
    const move = (event: PointerEvent) => {
      if (!active || event.pointerType !== "mouse") return;
      const bounds = element.getBoundingClientRect();
      pointerX = Math.max(
        -1,
        Math.min(1, ((event.clientX - bounds.left) / bounds.width) * 2 - 1),
      );
      pointerY = Math.max(
        -1,
        Math.min(1, ((event.clientY - bounds.top) / bounds.height) * 2 - 1),
      );
      schedule();
    };
    const leave = () => {
      pointerX = 0;
      pointerY = 0;
      schedule();
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        refresh();
      },
      { threshold: 0.05 },
    );
    observer.observe(element);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerleave", leave);
    finePointer.addEventListener("change", refresh);
    reduced.addEventListener("change", refresh);
    connection?.addEventListener("change", refresh);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    window.addEventListener("resize", schedule);
    return () => {
      reset();
      observer.disconnect();
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerleave", leave);
      finePointer.removeEventListener("change", refresh);
      reduced.removeEventListener("change", refresh);
      connection?.removeEventListener("change", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return (
    <figure
      ref={root}
      className={`illustration-hero ${compact ? "illustration-hero-compact" : ""}`}
      data-illustration-motion="static"
    >
      <div className="illustration-composition">
        <div className="illustration-halftone" aria-hidden="true" />
        <div className="illustration-orbit" aria-hidden="true" />
        <ProgressiveImage
          src="/illustrations/manga-halftone.webp"
          alt="Ilustrasi manga monokrom, karakter berambut bergelombang dengan kedua telapak tangan terbuka"
          className="illustration-portrait"
          fit="contain"
          priority
          optimized={{
            width: 1254,
            height: 1254,
            sizes:
              "(max-width: 767px) calc(100vw - 72px), (max-width: 1199px) 42vw, 480px",
          }}
        />
      </div>
      <div className="illustration-registration" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
    </figure>
  );
}
