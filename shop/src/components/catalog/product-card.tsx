import { Bookmark, Check, Plus, ShoppingCart } from "lucide-react";
import { priceLabel, type Product } from "@/data/products";
import { Button } from "../ui/button";
import { CategoryIcon } from "./category-icon";
import { Cover } from "./cover";

type CardProps = {
  product: Product;
  saved: boolean;
  inCart: boolean;
  onSave: () => void;
  onView: () => void;
  onAdd: () => void;
};

export function ProductMeta({ product, inCard = false }: { product: Product; inCard?: boolean }) {
  return (
    <div className="flex items-center gap-[7px] font-mono text-[11px] text-muted xl:text-xs">
      {inCard && <CategoryIcon category={product.category} />}
      {product.category}
      <span className={`items-center gap-[7px] ${inCard ? "hidden sm:inline-flex" : "inline-flex"}`}>
        <span aria-hidden className="mx-[3px] size-[3px] bg-current opacity-65" />
        {product.format}
      </span>
    </div>
  );
}

export function ProductCard({ product, saved, inCart, onSave, onView, onAdd }: CardProps) {
  return (
    <article className="group relative flex min-w-0 flex-col border border-line hover:border-muted motion-safe:transition-colors">
      <div className="overflow-hidden border-b border-line bg-subtle">
        <Cover product={product} />
        <button
          className="absolute top-1.5 right-1.5 z-1 size-8 sm:top-3 sm:right-3 border border-black/10 bg-white text-neutral-900 aria-pressed:bg-neutral-900 aria-pressed:text-white aria-[pressed=false]:hover:bg-neutral-100"
          aria-label={`Simpan ${product.name}`} aria-pressed={saved} onClick={onSave}
        >
          <Bookmark fill={saved ? "currentColor" : "none"} />
        </button>
      </div>
      <div className="flex flex-1 flex-col p-2 xs:p-2.5 sm:p-3.5 xl:p-[18px] xl:pb-[15px]">
        <ProductMeta product={product} inCard />
        <h2 className="mt-1.5 mb-2.5 text-[14px] sm:mt-[9px] sm:mb-3.5 sm:text-[16px] xl:text-[18px]">
          <button className="max-w-full text-left tracking-[inherit] wrap-anywhere after:absolute after:inset-0" onClick={onView}>{product.name}</button>
        </h2>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-1">
          <strong className="text-[13px] xs:text-[14px] sm:text-[17px]">{priceLabel(product.price)}</strong>
          <Button variant="cart" size="cart" aria-label={inCart ? "Buka keranjang" : `Tambah ${product.name} ke keranjang`} onClick={onAdd}>
            {inCart ? <Check /> : <>
              <ShoppingCart />
              <Plus className="absolute top-1 right-1 size-2.5 bg-inherit stroke-[2.4]" />
            </>}
          </Button>
        </div>
      </div>
    </article>
  );
}
