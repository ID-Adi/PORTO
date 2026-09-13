"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createWalkingScene, WalkingScene } from "./walking-scene";
import { WorkstationDisplay } from "./workstation-display";

type Connection = EventTarget & { saveData?: boolean; effectiveType?: string };
type Pose = { x: number; y: number; size: number; angle: number; ink: number; line: number };
type Beat = { at: number; name: string; pose: Pose };

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const ease = (value: number) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
const mix = (from: Pose, to: Pose, t: number): Pose => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
  size: from.size + (to.size - from.size) * t,
  angle: from.angle + (to.angle - from.angle) * t,
  ink: from.ink + (to.ink - from.ink) * t,
  line: from.line + (to.line - from.line) * t,
});

// Positions belong to the illustration; headings and reading surfaces never move.
const directions: Record<string, [number, number, number, number, number]> = {
  projects: [0.80, 1.18, -8, 0.16, 0.10],
  about: [0.24, 0.98, 7, 0.11, 0.28],
  writing: [0.78, 1.24, -5, 0.13, 0.08],
  experience: [0.22, 1.02, 6, 0.10, 0.25],
  contact: [0.77, 0.84, 0, 0.23, 0.06],
  featured: [0.80, 1.16, -7, 0.14, 0.10],
  notes: [0.24, 1.02, 6, 0.12, 0.25],
  archive: [0.78, 1.18, -4, 0.14, 0.08],
};

// Measured ink bounds, excluding the white margins of each 1254px asset.
const portraitInk = { left: 14 / 1254, right: 1239 / 1254, top: 174 / 1254, bottom: 1149 / 1254 };
const studioInk = { left: 17 / 1254, right: 1228 / 1254, top: 24 / 1254, bottom: 1230 / 1254 };
const inkFloor = (angle: number, inkBounds: typeof portraitInk, fullScene: boolean) => {
  const radians = angle * Math.PI / 180;
  return (inkBounds.bottom - 0.5) * Math.cos(radians) + (fullScene ? Math.max : Math.min)(
    (inkBounds.left - 0.5) * Math.sin(radians),
    (inkBounds.right - 0.5) * Math.sin(radians),
  );
};

export function IllustrationStory({
  children,
  className = "",
  variant = "home",
}: {
  children: ReactNode;
  className?: string;
  variant?: "home" | "journal";
}) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = root.current;
    const content = element?.querySelector<HTMLElement>(".illustration-story-content");
    const hero = element?.querySelector<HTMLElement>(".illustration-hero");
    const source = hero?.querySelector<HTMLImageElement>(".illustration-portrait img");
    const backdrop = element?.querySelector<HTMLElement>(".illustration-story-backdrop");
    const viewport = element?.querySelector<HTMLElement>(".illustration-story-viewport");
    const artwork = element?.querySelector<HTMLElement>(".illustration-story-artwork");
    const image = artwork?.querySelector<HTMLImageElement>("img");
    if (!element || !content || !hero || !source || !backdrop || !viewport || !artwork || !image) return;

    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const mobileHome = matchMedia("(max-width: 767px)");
    const narrow = matchMedia("(max-width: 767px), (pointer: coarse)");
    const connection = (navigator as Navigator & { connection?: Connection }).connection;
    const visualViewport = window.visualViewport;
    let disposed = false;
    let visible = false;
    let ready = false;
    let decodingSource = "";
    let allowed = false;
    let frame = 0;
    let dirty = true;
    let bounds = { height: 0, width: 0, start: 0, end: 1 };
    let origin = { x: 0, top: 0, size: 0 };
    let beats: Beat[] = [];
    let journeyEnd = 1;
    const first = variant === "home" ? "projects" : "featured";
    const fullScene = variant === "home";
    const inkBounds = fullScene ? studioInk : portraitInk;
    const floorInset = fullScene ? -8 : 1;

    const pose = (name: string): Pose => {
      const [x, scale, rotation, ink, line] = directions[name] ?? directions[first];
      const mobile = narrow.matches;
      const angle = rotation * (mobile ? 0.1 : 0.25);
      const radians = angle * Math.PI / 180;
      const rotate = (x: number, y: number) => ({
        x: (x - 0.5) * Math.cos(radians) - (y - 0.5) * Math.sin(radians),
        y: (x - 0.5) * Math.sin(radians) + (y - 0.5) * Math.cos(radians),
      });
      const corners = [
        rotate(inkBounds.left, inkBounds.top),
        rotate(inkBounds.right, inkBounds.top),
        rotate(inkBounds.left, inkBounds.bottom),
        rotate(inkBounds.right, inkBounds.bottom),
      ];
      const left = Math.min(...corners.map(point => point.x));
      const right = Math.max(...corners.map(point => point.x));
      const top = Math.min(...corners.map(point => point.y));
      const bottomEdge = inkFloor(angle, inkBounds, fullScene);
      const margin = mobile ? 8 : 16;
      const size = Math.max(1, Math.min(
        1400 * scale,
        (bounds.width - margin * 2) / (right - left),
        (bounds.height - (mobile ? 72 : 96)) / (bottomEdge - top),
      ));
      return {
        x: Math.max(margin - left * size, Math.min(bounds.width - margin - right * size, bounds.width * x)),
        // Keep the complete studio inside the screen; the portrait's cut waist meets its edge.
        y: bounds.height - bottomEdge * size + floorInset,
        size,
        angle,
        ink: ink * (mobile ? 0.65 : 1),
        line: line * (mobile ? 0.5 : 1),
      };
    };

    const measure = () => {
      const scroll = window.scrollY;
      const heroRect = hero.getBoundingClientRect();
      const imageRect = source.getBoundingClientRect();
      const height = visualViewport?.height ?? window.innerHeight;
      const width = visualViewport?.width ?? document.documentElement.clientWidth;
      const offsetTop = visualViewport?.offsetTop ?? 0;
      const offsetLeft = visualViewport?.offsetLeft ?? 0;
      const size = Math.min(imageRect.width, imageRect.height);
      bounds = {
        width,
        height,
        start: Math.max(0, heroRect.top + scroll - offsetTop - height * 0.18),
        end: Math.max(0, heroRect.bottom + scroll - offsetTop - height * 0.22),
      };
      bounds.end = Math.max(bounds.start + 160, bounds.end);
      journeyEnd = Math.max(bounds.end + 1, document.documentElement.scrollHeight - height);
      origin = { x: imageRect.left - offsetLeft + imageRect.width / 2, top: imageRect.top + scroll - offsetTop + imageRect.height / 2, size };
      beats = [{ at: bounds.end, name: first, pose: pose(first) }];
      const targets = variant === "home"
        ? ["projects", "about", "writing", "experience", "contact"].flatMap((name) => {
            const node = content.querySelector<HTMLElement>(`#${name}`);
            return node ? [{ node, name }] : [];
          })
        : [...content.querySelectorAll<HTMLElement>("[data-story-beat]")].map((node) => ({ node, name: node.dataset.storyBeat ?? first }));
      for (const { node, name } of targets) {
        const at = node.getBoundingClientRect().top + scroll - offsetTop - height * 0.40;
        // Cards on the same desktop grid row share one composition.
        if (at > beats[beats.length - 1].at + 60)
          beats.push({ at, name, pose: pose(name) });
      }
      backdrop.style.left = `${offsetLeft}px`;
      backdrop.style.top = `${offsetTop}px`;
      backdrop.style.width = `${width}px`;
      backdrop.style.height = `${height}px`;
      dirty = false;
    };

    const restore = () => {
      element.dataset.storyMode = "static";
      element.dataset.storyPhase = "hero";
      element.dataset.storyProgress = "0";
      element.style.removeProperty("--story-hero-ink");
      element.style.removeProperty("--story-hero-detail");
      element.style.removeProperty("--walk-mix");
      walking?.suspend();
    };
    const draw = () => {
      frame = 0;
      if (disposed || !allowed || !visible || document.hidden || !ready) return;
      if (dirty) measure();
      const scroll = window.scrollY;
      const progress = clamp((scroll - bounds.start) / (bounds.end - bounds.start));
      let target = beats[0].pose;
      let phase = progress === 0 ? "hero" : progress < 1 ? "transition" : first;
      if (progress < 1) {
        target = mix({ x: origin.x, y: origin.top - scroll, size: origin.size, angle: 0, ink: 1, line: 0 }, target, ease(progress));
        // Settle the contrast before the illustration reaches the reading sections.
        target.ink = 1 + (beats[0].pose.ink - 1) * ease(progress * 1.8);
      } else {
        for (let i = 1; i < beats.length; i++) {
          const before = beats[i - 1];
          const after = beats[i];
          const start = after.at - Math.min(bounds.height * 0.5, (after.at - before.at) * 0.7);
          const t = ease((scroll - start) / Math.max(1, after.at - start));
          target = mix(before.pose, after.pose, t);
          phase = t > 0.5 ? after.name : before.name;
          if (scroll < after.at) break;
        }
        // Keep the bottom aligned throughout interpolated chapter transitions too.
        target.y = bounds.height - inkFloor(target.angle, inkBounds, fullScene) * target.size + floorInset;
      }
      const handoff = fullScene && element.dataset.storyPhase === "hero" && progress > 0;
      element.dataset.storyMode = "animated";
      element.dataset.storyPhase = phase;
      if (handoff) {
        // Carry the currently visible debug/chart frame into the paused backdrop.
        // Otherwise the monitor contents jump back to their first frame at handoff.
        for (const [selector, property] of [
          [".workstation-debug-reel", "transform"], [".workstation-market-trace", "stroke-dashoffset"],
          [".workstation-pipeline-pulse", "transform"], [".workstation-cursor", "opacity"],
        ]) {
          const from = hero.querySelector<SVGElement>(selector);
          const to = artwork.querySelector<SVGElement>(selector);
          if (from && to) {
            const snapshot = () => {
              if (disposed || element.dataset.storyPhase === "hero") return;
              // Snapshot the painted property, not the animation clock: SVG use
              // instances do not share a WAAPI timeline across browser engines.
              to.style.animationName = "none";
              to.style.setProperty(property, getComputedStyle(from).getPropertyValue(property));
            };
            snapshot();
            const animation = from.getAnimations()[0];
            if (animation) void animation.ready.then(snapshot).catch(() => {});
          }
        }
      }
      element.dataset.storyProgress = progress.toFixed(3);
      element.style.setProperty("--story-hero-ink", progress > 0 ? "0" : "1");
      element.style.setProperty("--story-hero-detail", String(1 - ease(progress)));
      artwork.style.transform = `translate3d(${target.x}px, ${target.y}px, 0) rotate(${target.angle}deg) scale(${target.size / 600}) translate(-50%, -50%)`;
      artwork.style.setProperty("--story-ink", String(progress > 0 ? target.ink : 0));
      artwork.style.setProperty("--story-line", String(progress > 0 ? target.line : 0));
      const walkMix = walking?.draw({
        scroll,
        start: bounds.end + bounds.height * 0.1,
        end: journeyEnd,
        width: bounds.width,
        height: bounds.height,
        mobile: narrow.matches || !connection?.effectiveType,
      }) ?? 0;
      element.style.setProperty("--walk-mix", String(walkMix));
    };
    const schedule = () => {
      if (!disposed && allowed && visible && !document.hidden && ready && !frame)
        frame = requestAnimationFrame(draw);
    };
    const invalidate = () => { dirty = true; schedule(); };
    const decoded = () => {
      const url = image.currentSrc || image.src;
      if (!url || decodingSource === url) return;
      decodingSource = url;
      // `complete` only confirms the download. Wait for pixels to be decoded
      // before hiding the semantic hero, including cached responsive sources.
      void image.decode().then(() => {
        if (disposed || decodingSource !== url || image.currentSrc !== url) return;
        ready = true;
        invalidate();
      }).catch(() => {
        if (!disposed && decodingSource === url) { ready = false; restore(); }
      });
    };
    const loadSource = () => {
      if (!allowed || !source.complete || source.naturalWidth === 0) return;
      // Reuse the already selected/loaded responsive URL: no second asset or larger download.
      if (image.getAttribute("src") !== source.currentSrc) {
        ready = false;
        decodingSource = "";
        image.src = source.currentSrc;
      }
      if (image.complete && image.naturalWidth > 0) decoded();
    };
    const loaded = () => {
      if (disposed) return;
      decoded();
    };
    const failed = () => { ready = false; restore(); };
    const refresh = () => {
      allowed = !(fullScene && mobileHome.matches) && !reduced.matches && navigator.onLine && !connection?.saveData && !["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? "");
      cancelAnimationFrame(frame);
      frame = 0;
      if (!allowed) restore();
      else if (document.hidden) walking?.suspend();
      else { dirty = true; loadSource(); schedule(); }
    };
    const walking = variant === "home" ? createWalkingScene(element, schedule) : null;
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) invalidate();
      else { cancelAnimationFrame(frame); frame = 0; walking?.suspend(); }
    });
    const resize = new ResizeObserver(invalidate);
    const mutation = new MutationObserver(() => {
      resize.disconnect();
      for (const node of [element, hero, viewport, ...content.children]) resize.observe(node);
      invalidate();
    });
    visibility.observe(element.closest(".experience-shell") ?? element);
    for (const node of [element, hero, viewport, ...content.children]) resize.observe(node);
    mutation.observe(content, { childList: true, subtree: true });
    source.addEventListener("load", loadSource);
    image.addEventListener("load", loaded);
    image.addEventListener("error", failed);
    reduced.addEventListener("change", refresh);
    narrow.addEventListener("change", invalidate);
    mobileHome.addEventListener("change", refresh);
    connection?.addEventListener("change", refresh);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", invalidate);
    visualViewport?.addEventListener("resize", invalidate);
    visualViewport?.addEventListener("scroll", invalidate);
    window.addEventListener("pageshow", invalidate);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
    void document.fonts.ready.then(() => { if (!disposed) invalidate(); });
    refresh();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      visibility.disconnect();
      resize.disconnect();
      mutation.disconnect();
      walking?.dispose();
      source.removeEventListener("load", loadSource);
      image.removeEventListener("load", loaded);
      image.removeEventListener("error", failed);
      reduced.removeEventListener("change", refresh);
      narrow.removeEventListener("change", invalidate);
      mobileHome.removeEventListener("change", refresh);
      connection?.removeEventListener("change", refresh);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", invalidate);
      visualViewport?.removeEventListener("resize", invalidate);
      visualViewport?.removeEventListener("scroll", invalidate);
      window.removeEventListener("pageshow", invalidate);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
      restore();
    };
  }, [variant]);

  return (
    <div ref={root} className={`illustration-story ${className}`} data-story-variant={variant} data-story-mode="static" data-story-phase="hero" data-story-progress="0">
      <div className="illustration-story-backdrop" aria-hidden="true">
        <div className="illustration-story-viewport">
          <div className="illustration-story-artwork">
            {/* The source is assigned only after the hero image loads. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt="" width={600} height={600} decoding="async" />
            {variant === "home" && <WorkstationDisplay backdrop />}
            <div className="illustration-story-trace" />
          </div>
          {variant === "home" && <WalkingScene />}
        </div>
      </div>
      <div className="illustration-story-content">{children}</div>
    </div>
  );
}
