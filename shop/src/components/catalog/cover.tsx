import Image from "next/image";
import type { Product } from "@/data/products";

export function Cover({ product, thumbnail = false }: { product: Product; thumbnail?: boolean }) {
  const extension = product.id === "orbit" ? "webp" : "svg";
  return (
    <Image
      src={`/covers/${product.id}.${extension}`}
      alt="" width={900} height={540} unoptimized
      className={`block aspect-[5/3] h-auto object-cover motion-safe:transition-transform motion-safe:duration-350 motion-safe:group-has-[h2_button:hover]:scale-[1.035] ${thumbnail ? "w-1/5" : "w-full"}`}
    />
  );
}
