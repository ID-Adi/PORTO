"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bookmark, CloudOff, SearchX } from "lucide-react";
import { useShop } from "@/context/shop";
import { catalog, readFilter, writeFilter, type Card, type Category, type Filter } from "@/lib/catalog";
import { CatalogFilters } from "./catalog/catalog-filters";
import { CardSkeletons, gridStyle, ProductCard } from "./catalog/product-card";
import { SearchHero } from "./catalog/search-hero";
import { ShopShell } from "./shop-shell";
import { Button } from "./ui/button";

type Result = { key: string; rows: Card[]; total: number; next: number | null; error?: string };

function Notice({ icon: Icon, title, text, action, onAction }: { icon: typeof Bookmark; title: string; text: string; action: string; onAction: () => void }) {
  return <section className="flex flex-col items-center gap-3.5 px-4 pt-[42px] pb-[72px] text-center">
    <Icon className="size-[38px] stroke-[1.4]" /><h2 className="text-[18px]">{title}</h2>
    <p className="max-w-[46ch] leading-[1.6] text-muted">{text}</p><Button onClick={onAction}>{action}</Button>
  </section>;
}

/** URL dibaca langsung, bukan dari render terakhir, supaya dua perubahan beruntun tidak saling menimpa. */
function navigate(patch: Partial<Filter>) {
  const query = writeFilter({ ...readFilter(new URLSearchParams(window.location.search)), ...patch });
  window.history.replaceState(null, "", query ? "/?" + query : "/");
}

export function Storefront() {
  const router = useRouter(), params = useSearchParams();
  const filter = readFilter(new URLSearchParams(params));
  const shop = useShop();
  const key = writeFilter({ ...filter, saved: false });
  const [categories, setCategories] = useState<Category[]>([]);
  const [result, setResult] = useState<Result>();
  const [draft, setDraft] = useState({ url: filter.q, text: filter.q });
  const [attempt, retry] = useState(0);
  const [more, setMore] = useState<"" | "busy" | string>("");
  // URL yang berubah lewat tombol kembali mengganti teks pencarian.
  if (draft.url !== filter.q) setDraft({ url: filter.q, text: filter.q });

  const reset = () => navigate({ q: "", category: "", sort: "featured", stock: false });

  useEffect(() => { catalog.categories().then(setCategories).catch(() => { /* Kegagalan katalog tampil di daftar produk. */ }); }, [attempt]);
  useEffect(() => {
    if (draft.text === draft.url) return;
    const timer = setTimeout(() => navigate({ q: draft.text.trim() }), 300);
    return () => clearTimeout(timer);
  }, [draft]);
  useEffect(() => {
    let active = true;
    catalog.products(readFilter(new URLSearchParams(key)), 0).then(page => { if (active) setResult({ key, ...page }); })
      .catch(e => { if (active) setResult({ key, rows: [], total: 0, next: null, error: e.message }); });
    return () => { active = false; };
  }, [key, attempt]);

  // Harga atau stok berubah di server. Baris yang sudah dimuat dibaca ulang tanpa mengosongkan layar.
  const loaded = useRef(0);
  useEffect(() => { loaded.current = result?.key === key ? result.rows.length : 0; }, [key, result]);
  useEffect(() => {
    if (!shop.revision) return;
    let active = true;
    void (async () => {
      const filter = readFilter(new URLSearchParams(key)), rows: Card[] = [];
      let page = await catalog.products(filter, 0);
      rows.push(...page.rows);
      while (page.next !== null && rows.length < loaded.current) {
        page = await catalog.products(filter, page.next);
        rows.push(...page.rows.filter(r => !rows.some(p => p.id === r.id)));
      }
      if (active) setResult({ key, rows, total: page.total, next: page.next });
      const list = await catalog.categories();
      if (active) setCategories(list);
    })().catch(() => { /* Data di layar tetap dipakai sampai perubahan berikutnya. */ });
    return () => { active = false; };
  }, [key, shop.revision]);

  async function loadMore() {
    if (!result || result.next === null) return;
    setMore("busy");
    try {
      const page = await catalog.products(filter, result.next);
      setResult(now => now?.key === key ? { ...now, ...page, rows: [...now.rows, ...page.rows.filter(r => !now.rows.some(p => p.id === r.id))] } : now);
      setMore("");
    } catch (e) { setMore((e as Error).message); }
  }

  const wishes = shop.wishes;
  const gone = wishes?.filter(w => "unavailable" in w) ?? [];
  const word = draft.text.trim().toLocaleLowerCase("id");
  const saved = wishes?.filter((w): w is Card => !("unavailable" in w) && w.name.toLocaleLowerCase("id").includes(word));
  const loading = filter.saved ? !wishes && !shop.error : result?.key !== key;
  const rows = filter.saved ? saved ?? [] : result?.rows ?? [];
  const failure = filter.saved ? (!wishes ? shop.error : "") : result?.error;

  return (
    <ShopShell savedOnly={filter.saved}>
      <SearchHero savedOnly={filter.saved} query={draft.text} onChange={text => setDraft({ ...draft, text })} dialogOpen={shop.open} signedIn={!!shop.session.user} />
      <div aria-hidden className="hatch screen-line h-2.5 md:h-3.5" />
      {!filter.saved && <CatalogFilters categories={categories} filter={filter} onChange={navigate} />}
      <p aria-live="polite" className="sr-only">{loading ? "Memuat produk" : `${filter.saved ? rows.length : result?.total ?? 0} produk ditemukan`}</p>
      {loading ? <CardSkeletons /> : failure ? (
        <Notice icon={CloudOff} title="Katalog belum bisa dimuat" text={failure} action="Coba lagi" onAction={() => { retry(n => n + 1); void shop.refresh(); }} />
      ) : <>
        {!!rows.length && <section className={gridStyle} aria-label="Daftar produk">{rows.map((p, i) => <ProductCard key={p.id} product={p} priority={i < 2} />)}</section>}
        {filter.saved && gone.map(w => <p key={w.id} className="mx-gutter mb-2 flex items-center justify-between gap-3 border border-line p-3 text-muted">
          Produk tersimpan tidak lagi dijual. <button className="font-medium underline" onClick={() => void shop.toggleWish(w.id)}>Hapus</button></p>)}
        {!rows.length && !gone.length && (filter.saved && !word
          ? <Notice icon={Bookmark} title="Belum ada produk tersimpan" text="Gunakan ikon penanda di kartu produk untuk menyimpannya." action="Jelajahi katalog" onAction={() => router.replace("/")} />
          : <Notice icon={SearchX} title="Produk tidak ditemukan" text="Coba kata kunci lain atau pilih kategori berbeda." action="Hapus filter" onAction={reset} />)}
        {!filter.saved && result && result.next !== null && <div className="px-gutter pb-8 text-center">
          <Button variant="outline" disabled={more === "busy"} onClick={() => void loadMore()}>{more === "busy" ? "Memuat…" : `Muat lagi (${result.total - rows.length})`}</Button>
          {more && more !== "busy" && <p role="alert" className="mt-2">{more}</p>}
        </div>}
      </>}
    </ShopShell>
  );
}
