"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { normalizeImageUrl } from "@/lib/image-url";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import Image from "next/image";

type ProgressiveImageProps = {
  src?: string | null;
  alt: string;
  className?: string;
  fit?: "cover" | "contain";
  priority?: boolean;
  aspectRatio?: string;
  avatar?: boolean;
  optimized?: { width: number; height: number; sizes: string };
};

export function ProgressiveImage(props: ProgressiveImageProps) {
  const src = normalizeImageUrl(props.src);
  return <ImageSurface key={src} {...props} src={src} />;
}

function ImageSurface({
  src,
  alt,
  className,
  fit = "cover",
  priority = false,
  aspectRatio,
  avatar = false,
  optimized,
}: ProgressiveImageProps) {
  const [state, setState] = useState(src ? "loading" : "empty");
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!src) return;
    const frame = requestAnimationFrame(() => {
      if (ref.current?.complete)
        setState(ref.current.naturalWidth > 0 ? "loaded" : "error");
    });
    const timer = window.setTimeout(
      () =>
        setState((current) => (current === "loading" ? "waiting" : current)),
      8000,
    );
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [src]);

  return (
    <span
      className={cn("experience-image", className)}
      style={{ aspectRatio } as CSSProperties}
      data-image-state={state}
    >
      <span
        className="experience-image-fallback"
        aria-hidden={state === "loaded"}
      >
        <span className="experience-image-mark" aria-hidden="true">
          ＋
        </span>
        <span>
          {state === "error"
            ? `Gambar tidak tersedia — ${alt}`
            : state === "waiting"
              ? `Gambar menyusul — ${alt}`
              : alt}
        </span>
      </span>
      {state === "loading" && (
        <Skeleton as="span" className="experience-shimmer" aria-hidden="true" />
      )}
      {src && (avatar || optimized) ? (
        <Image
          ref={ref}
          src={src}
          alt={alt}
          aria-hidden={state === "error"}
          width={optimized?.width ?? 96}
          height={optimized?.height ?? 96}
          sizes={optimized?.sizes ?? "58px"}
          priority={priority}
          className={cn(
            "experience-image-content",
            fit === "contain" && "experience-image-contain",
          )}
          onLoad={() => setState("loaded")}
          onError={() => setState("error")}
        />
      ) : (
        src && (
          // Dynamic article images may come from an existing allowlisted upload origin.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={ref}
            src={src}
            alt={alt}
            aria-hidden={state === "error"}
            loading={priority ? "eager" : "lazy"}
            decoding="async"
            fetchPriority={priority ? "high" : "auto"}
            className={cn(
              "experience-image-content",
              fit === "contain" && "experience-image-contain",
            )}
            onLoad={() => setState("loaded")}
            onError={() => setState("error")}
          />
        )
      )}
    </span>
  );
}
