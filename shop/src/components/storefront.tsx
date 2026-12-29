"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bookmark, CloudOff, SearchX } from "lucide-react";
import { useShop } from "@/context/shop";
import { catalog, readFilter, writeFilter, type Card, type Category, type Filter } from "@/lib/catalog";
import { CatalogFilters } from "./catalog/catalog-filters";
import { CardSkeleton, CardSkeletons, gridStyle, ProductCard } from "./catalog/product-card";
import { ScrollTop } from "./catalog/scroll-top";
import { SearchHero } from "./catalog/search-hero";
import { ShopShell } from "./shop-shell";
import { Button } from "./ui/button";

/** Hasil terakhir selama tab terbuka. Kembali dari halaman produk langsung menampilkan daftar yang sama, jadi posisi gulir tidak hilang. */
let last: Result | undefined;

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
  const [result, setResult] = useState<Result | undefined>(() => last?.key === key ? last : undefined);
  const [draft, setDraft] = useState({ url: filter.q, text: filter.q });
  const [attempt, retry] = useState(0);
  const [failed, setFailed] = useState<{ key: string; offset: number; text: string }>();
  const sentinel = useRef<HTMLDivElement>(null);
  // URL yang berubah lewat tombol kembali mengganti teks pencarian.
  if (draft.url !== filter.q) setDraft({ url: filter.q, text: filter.q });

  const reset = () => navigate({ q: "", category: "", sort: "featured", stock: false });

  useEffect(() => { catalog.categories().then(setCategories).catch(() => { /* Kegagalan katalog tampil di daftar produk. */ }); }, [attempt, shop.revision]);
  useEffect(() => {
    if (draft.text === draft.url) return;
    const timer = setTimeout(() => navigate({ q: draft.text.trim() }), 300);
    return () => clearTimeout(timer);
  }, [draft]);

  // Dipakai saat dibuka, dicoba lagi, dan saat harga atau stok berubah di server. Semua baris yang sudah dimuat dibaca ulang tanpa mengosongkan layar.
  const loaded = useRef(0);
  useEffect(() => {
    loaded.current = result?.key === key ? result.rows.length : 0;
    if (result && !result.error) last = result;
  }, [key, result]);
  useEffect(() => {
    let active = true;
    void (async () => {
      const filter = readFilter(new URLSearchParams(key));
      let page = await catalog.products(filter, 0);
      const rows = [...page.rows];
      while (active && page.next !== null && rows.length < loaded.current) {
        page = await catalog.products(filter, page.next);
        rows.push(...page.rows.filter(r => !rows.some(p => p.id === r.id)));
      }
      if (active) setResult({ key, rows, total: page.total, next: page.next });
    })().catch(e => {
      // Data yang sudah di layar tetap dipakai sampai perubahan berikutnya.
      if (active) setResult(now => now?.key === key && now.rows.length ? now : { key, rows: [], total: 0, next: null, error: e.message });
    });
    return () => { active = false; };
  }, [key, attempt, shop.revision]);

  // Halaman berikutnya dimuat sebelum pembeli sampai di ujung daftar. Batas atas dibuat sangat jauh supaya gulir cepat yang melewati kartu kerangka tetap memuat.
  const next = !filter.saved && result?.key === key ? result.next : null;
  const stuck = failed?.key === key && failed.offset === next ? failed.text : "";
  useEffect(() => {
    const target = sentinel.current;
    if (next === null || stuck || !target) return;
    let active = true, busy = false;
    const observer = new IntersectionObserver(async entries => {
      if (!entries.at(-1)?.isIntersecting || busy) return;
      busy = true;
      try {
        const page = await catalog.products(readFilter(new URLSearchParams(key)), next);
        if (active) setResult(now => now?.key === key && now.next === next ? { ...now, ...page, rows: [...now.rows, ...page.rows.filter(r => !now.rows.some(p => p.id === r.id))] } : now);
      } catch (e) { if (active) setFailed({ key, offset: next, text: (e as Error).message }); }
    }, { rootMargin: "1000000px 0px 1000px" });
    observer.observe(target);
    return () => { active = false; observer.disconnect(); };
  }, [key, next, stuck]);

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
        {!!rows.length && <section className={gridStyle} aria-label="Daftar produk">{rows.map((p, i) => <ProductCard key={p.id} product={p} priority={i < 2} />)}
          {next !== null && !stuck && Array.from({ length: Math.max(1, Math.min(10, result!.total - rows.length)) }, (_, i) => <CardSkeleton key={"skeleton-" + i} ref={i ? undefined : sentinel} />)}</section>}
        {filter.saved && gone.map(w => <p key={w.id} className="mx-gutter mb-2 flex items-center justify-between gap-3 border border-line p-3 text-muted">
          Produk tersimpan tidak lagi dijual. <button className="font-medium underline" onClick={() => void shop.toggleWish(w.id)}>Hapus</button></p>)}
        {!rows.length && !gone.length && (filter.saved && !word
          ? <Notice icon={Bookmark} title="Belum ada produk tersimpan" text="Gunakan ikon penanda di kartu produk untuk menyimpannya." action="Jelajahi katalog" onAction={() => router.replace("/")} />
          : <Notice icon={SearchX} title="Produk tidak ditemukan" text="Coba kata kunci lain atau pilih kategori berbeda." action="Hapus filter" onAction={reset} />)}
        {stuck && <div role="alert" className="flex flex-col items-center gap-3 px-gutter pb-8 text-center"><p>{stuck}</p>
          <Button variant="outline" onClick={() => setFailed(undefined)}>Coba lagi</Button></div>}
      </>}
      <ScrollTop />
    </ShopShell>
  );
}
