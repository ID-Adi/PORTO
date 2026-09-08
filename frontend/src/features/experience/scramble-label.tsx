"use client";

import { useCallback, useEffect, useRef } from "react";
import { useMotionPreference } from "./use-motion-preference";

export function ScrambleLabel({
  children,
  className = "",
}: {
  children: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const frame = useRef(0);
  const animatedOnce = useRef(false);
  const motion = useMotionPreference();
  const play = useCallback(() => {
    if (!motion || !ref.current || document.hidden) return;
    cancelAnimationFrame(frame.current);
    const start = performance.now();
    const update = (now: number) => {
      const progress = Math.min((now - start) / 420, 1);
      if (ref.current)
        ref.current.textContent = [...children]
          .map((char, index) =>
            char === " " || index / children.length < progress
              ? char
              : "01/+-"[Math.floor(Math.random() * 5)],
          )
          .join("");
      if (progress < 1) frame.current = requestAnimationFrame(update);
    };
    frame.current = requestAnimationFrame(update);
  }, [children, motion]);
  useEffect(() => {
    const node = ref.current;
    if (motion && !animatedOnce.current) {
      animatedOnce.current = true;
      frame.current = requestAnimationFrame(play);
    }
    return () => {
      cancelAnimationFrame(frame.current);
      if (node) node.textContent = children;
    };
  }, [children, motion, play]);
  return (
    <span
      className={className}
      onPointerEnter={play}
      onFocus={play}
      tabIndex={0}
    >
      <span className="sr-only">{children}</span>
      <span ref={ref} aria-hidden="true">
        {children}
      </span>
    </span>
  );
}
