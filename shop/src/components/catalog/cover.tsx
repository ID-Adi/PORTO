"use client";

import Image from "next/image";
import { useState } from "react";
import { ImageOff } from "lucide-react";

type Props = { src: string | null; alt?: string; className?: string; priority?: boolean };

/** Gambar rusak atau kosong diganti bidang netral. Ukuran tetap menjaga tata letak. */
export function Cover({ src, alt = "", className = "w-full", priority = false }: Props) {
  const [failed, setFailed] = useState<string | null>(null);
  const style = `block aspect-[5/3] h-auto object-cover motion-safe:transition-transform motion-safe:duration-350 motion-safe:group-has-[h2_a:hover]:scale-[1.035] ${className}`;
  if (!src || failed === src) return <span aria-hidden className={`hatch !flex items-center justify-center text-muted ${style}`}><ImageOff /></span>;
  return <Image src={src} alt={alt} width={900} height={540} unoptimized priority={priority} className={style} onError={() => setFailed(src)} />;
}
