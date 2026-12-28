import type { Ref } from "react";
import Link from "next/link";
import { Bookmark, Plus, ShoppingCart } from "lucide-react";
import { useShop } from "@/context/shop";
import { money } from "@/lib/billing";
import { stockLabel, type Card } from "@/lib/catalog";
import { Button } from "../ui/button";
import { Cover } from "./cover";

export const StockBadge = ({ available, className = "" }: { available: boolean; className?: string }) => (
  <span className={`inline-flex h-6 items-center gap-1.5 border px-2 font-mono text-[11px] ${available ? "border-black/10 bg-white text-neutral-900" : "border-neutral-900 bg-neutral-900 text-white"} ${className}`}>
    {available && <span aria-hidden className="size-1.5 rounded-full bg-emerald-600" />}{available ? "Ready" : "Sold out"}
  </span>
);

export function ProductCard({ product, priority = false }: { product: Card; priority?: boolean }) {
  const shop = useShop();
  const saved = shop.saved(product.id), quick = product.quickVariantId;
  return (
    <article className="group relative flex min-w-0 flex-col border border-line hover:border-muted motion-safe:transition-colors">
      <div className={`overflow-hidden border-b border-line bg-subtle ${product.available ? "" : "opacity-60"}`}>
        <Cover src={product.thumbnail} priority={priority} />
      </div>
      <button
        className="absolute top-1.5 left-1.5 z-1 size-8 border border-black/10 bg-white text-neutral-900 aria-pressed:bg-neutral-900 aria-pressed:text-white aria-[pressed=false]:hover:bg-neutral-100 sm:top-2.5 sm:left-2.5"
        aria-label={`Simpan ${product.name}`} aria-pressed={saved} disabled={!shop.wishes} onClick={() => void shop.toggleWish(product.id)}
      >
        <Bookmark fill={saved ? "currentColor" : "none"} />
      </button>
      <StockBadge available={product.available} className="pointer-events-none absolute top-1.5 right-1.5 z-1 sm:top-2.5 sm:right-2.5" />
      <div className="flex flex-1 flex-col p-2 xs:p-2.5 sm:p-3.5">
        <p className="truncate font-mono text-[11px] text-muted">{product.category.name}{product.variantCount > 1 && ` · ${product.variantCount} varian`}</p>
        <h2 className="mt-1.5 mb-2.5 text-[14px] sm:mt-[9px] sm:mb-3.5 sm:text-[15px]">
          <Link className="max-w-full text-left tracking-[inherit] wrap-anywhere after:absolute after:inset-0" href={"/products/" + product.slug}>{product.name}</Link>
        </h2>
        <p className="mt-auto mb-1 text-[12px] text-muted tabular-nums">{stockLabel(product)}</p>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <div>
            {product.compareAt && <s className="block text-[11px] text-muted">{money(product.compareAt)}</s>}
            <strong className="text-[13px] xs:text-[14px] sm:text-[16px]">{money(product.price)}</strong>
          </div>
          {quick !== null && <Button variant="cart" size="cart" className="z-1" disabled={shop.busy} aria-label={`Tambah ${product.name} ke keranjang`} onClick={() => void shop.add(quick, 1, product.price)}>
            <ShoppingCart />
            <Plus className="absolute top-1 right-1 size-2.5 bg-inherit stroke-[2.4]" />
          </Button>}
        </div>
      </div>
    </article>
  );
}

export const gridStyle = "grid grid-cols-2 gap-2.5 p-gutter sm:gap-3.5 md:grid-cols-3 lg:grid-cols-4 min-[1180px]:grid-cols-5";
export const CardSkeleton = ({ ref }: { ref?: Ref<HTMLDivElement> }) => (
  <div ref={ref} aria-hidden className="border border-line motion-safe:animate-pulse">
    <div className="aspect-[5/3] bg-subtle" /><div className="grid gap-3 p-3.5"><div className="h-3 w-1/3 bg-subtle" /><div className="h-4 w-4/5 bg-subtle" /><div className="h-5 w-2/5 bg-subtle" /></div>
  </div>
);
export const CardSkeletons = ({ count = 10 }: { count?: number }) => (
  <div role="status" aria-label="Memuat produk" className={gridStyle}>
    {Array.from({ length: count }, (_, i) => <CardSkeleton key={i} />)}
  </div>
);
