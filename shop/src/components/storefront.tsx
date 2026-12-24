"use client";

import { useState } from "react";
import { ArrowUpRight, Bookmark, SearchX } from "lucide-react";
import { products, searchProducts, type Category, type Product, type SortOrder } from "@/data/products";
import { useCollection } from "@/hooks/use-collection";
import { CatalogFilters } from "./catalog/catalog-filters";
import { ProductCard } from "./catalog/product-card";
import { SearchHero } from "./catalog/search-hero";
import { ShopDialog, type Panel } from "./shop-dialog";
import { ShopHeader } from "./shop-header";
import { Button } from "./ui/button";

export function Storefront() {
  const [category, setCategory] = useState<Category>("Semua");
  const [sort, setSort] = useState<SortOrder>("Terpopuler");
  const [query, setQuery] = useState("");
  const [savedOnly, setSavedOnly] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const saved = useCollection("pawa-shop-saved");
  const cart = useCollection("pawa-shop-cart");
  const results = searchProducts(savedOnly ? saved.items : products, query, category, sort);
  const emptySaved = savedOnly && !saved.items.length;
  const EmptyIcon = emptySaved ? Bookmark : SearchX;

  function reset(onlySaved: boolean) {
    setSavedOnly(onlySaved);
    setQuery("");
    setCategory("Semua");
    setSort("Terpopuler");
    window.scrollTo({ top: 0 });
  }

  function add(product: Product) {
    if (!cart.ids.includes(product.id)) cart.toggle(product.id);
    setPanel({ view: "cart" });
  }

  return (
    <div className="mx-auto min-h-screen w-[calc(100%-16px)] max-w-[1136px] border-x border-line md:w-[calc(100%-24px)] xl:w-[calc(100%-48px)]">
      <ShopHeader savedOnly={savedOnly} savedCount={saved.ids.length} cartCount={cart.ids.length}
        onNavigate={reset} onCart={() => setPanel({ view: "cart" })} />
      <main>
        <SearchHero savedOnly={savedOnly} query={query} onChange={setQuery} dialogOpen={!!panel} />
        <div aria-hidden className="hatch screen-line h-2.5 md:h-3.5" />
        <CatalogFilters category={category} onCategory={setCategory} sort={sort} onSort={setSort} />
        <p aria-live="polite" className="sr-only">{results.length} produk ditemukan</p>
        <section className="grid grid-cols-2 gap-2.5 p-gutter sm:gap-4 xl:gap-x-5 xl:gap-y-6" aria-label="Daftar produk">
          {results.map(product => (
            <ProductCard
              key={product.id} product={product}
              saved={saved.ids.includes(product.id)} inCart={cart.ids.includes(product.id)}
              onSave={() => saved.toggle(product.id)}
              onView={() => setPanel({ view: "product", product })}
              onAdd={() => add(product)}
            />
          ))}
        </section>
        {!results.length && (
          <section className="flex flex-col items-center gap-3.5 px-4 pt-[42px] pb-[72px] text-center">
            <EmptyIcon className="size-[38px] stroke-[1.4]" />
            <h2 className="text-[18px]">{emptySaved ? "Belum ada produk tersimpan" : "Produk tidak ditemukan"}</h2>
            <p className="leading-[1.6] text-muted">
              {emptySaved ? "Gunakan ikon penanda di kartu produk untuk menyimpannya." : "Coba kata kunci lain atau pilih kategori berbeda."}
            </p>
            <Button onClick={() => reset(savedOnly && !emptySaved)}>{emptySaved ? "Jelajahi katalog" : "Hapus filter"}</Button>
          </section>
        )}
      </main>

      <footer className="screen-line flex items-center justify-between border-t border-line p-gutter font-mono text-xs font-[450] text-muted">
        <span>© 2026 PAWA Shop</span>
        <a className="hover:text-ink" target="_blank" rel="noreferrer" href="https://pawa.my.id">pawa.my.id <ArrowUpRight /></a>
      </footer>
      {panel && <ShopDialog panel={panel} setPanel={setPanel} cart={cart} add={add} />}
    </div>
  );
}
