"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Bookmark, CloudOff, Mail, Minus, Plus, ShoppingBag, Zap } from "lucide-react";
import { useShop } from "@/context/shop";
import { ApiError, money } from "@/lib/billing";
import { catalog, stockLabel, type Product } from "@/lib/catalog";
import { Cover } from "../catalog/cover";
import { gridStyle, ProductCard, StockBadge } from "../catalog/product-card";
import { ShopShell } from "../shop-shell";
import { Button } from "../ui/button";
import { LinkedText } from "../ui/linked-text";

const Section = ({ title, text }: { title: string; text: string | null }) => text ? (
  <section className="border-t border-line py-5"><h2 className="mb-2 text-[17px]">{title}</h2><p className="max-w-[68ch] leading-[1.7] wrap-anywhere whitespace-pre-line text-muted"><LinkedText text={text} /></p></section>
) : null;

function Detail({ product }: { product: Product }) {
  const router = useRouter(), shop = useShop();
  const [variantId, setVariant] = useState((product.variants.find(v => v.available) ?? product.variants[0]).id);
  const [quantity, setQuantity] = useState(1);
  const images = [product.thumbnail, ...product.gallery.filter(g => g !== product.thumbnail)];
  const [image, setImage] = useState(0);
  const variant = product.variants.find(v => v.id === variantId) ?? product.variants[0];
  const amount = Math.max(1, Math.min(quantity, variant.maxQuantity || 1));
  const saved = shop.saved(product.id);
  return <>
    <div className="grid gap-5 p-gutter md:grid-cols-[1.15fr_1fr] md:gap-8 md:py-7">
      <div className="min-w-0">
        <div className="border border-line"><Cover src={images[image]} alt={"Tampilan " + product.name} priority /></div>
        {images.length > 1 && <div className="mt-2.5 flex gap-2 overflow-x-auto" role="group" aria-label="Galeri">
          {images.map((src, i) => <button key={i} aria-label={"Gambar " + (i + 1)} aria-pressed={image === i} onClick={() => setImage(i)} className="w-20 shrink-0 border border-line aria-pressed:border-ink"><Cover src={src} /></button>)}
        </div>}
      </div>
      <div className="min-w-0">
        <p className="font-mono text-xs text-muted"><Link href={"/?category=" + product.category.slug}>{product.category.name}</Link></p>
        <h1 className="mt-2 text-[26px] leading-[1.15] font-[640] tracking-[-.05em] wrap-anywhere md:text-[34px]">{product.name}</h1>
        {product.short && <p className="mt-3 leading-[1.6] wrap-anywhere text-muted"><LinkedText text={product.short} /></p>}
        <p className="mt-5 flex items-baseline gap-2.5"><strong className="text-[26px]">{money(variant.price)}</strong>{variant.compareAt && <s className="text-muted">{money(variant.compareAt)}</s>}</p>
        <p className="mt-2.5 flex items-center gap-2.5 text-[13px] text-muted tabular-nums"><StockBadge available={variant.available} />{stockLabel(variant)}</p>
        <fieldset className="mt-5"><legend className="mb-2 font-mono text-xs text-muted">Varian</legend>
          <div className="grid gap-2">{product.variants.map(v => <label key={v.id} className="flex cursor-pointer items-center gap-3 border border-stroke p-3 has-checked:border-ink has-checked:bg-subtle has-focus-visible:outline-2 has-focus-visible:outline-accent">
            <input type="radio" name="variant" className="accent-ink" checked={v.id === variant.id} onChange={() => { setVariant(v.id); setQuantity(1); }} />
            <span className="min-w-0 flex-1 wrap-anywhere"><span className="font-medium">{v.name}</span><span className="block text-[13px] text-muted">{[v.duration, v.license, v.available ? null : "Stok habis"].filter(Boolean).join(" · ")}</span></span>
            <span className="tabular-nums">{money(v.price)}</span>
          </label>)}</div>
        </fieldset>
        {variant.description && <p className="mt-3 text-[13px] wrap-anywhere text-muted"><LinkedText text={variant.description} /></p>}
        <p className="mt-4 flex items-start gap-2 text-[13px] text-muted">{variant.requiresEmailActivation
          ? <><Mail className="mt-0.5" />Aktivasi melalui email. Satu alamat email untuk setiap unit.</> : <><Zap className="mt-0.5" />Lisensi muncul di halaman pesanan setelah pembayaran dikonfirmasi.</>}</p>
        <div className="mt-5 flex items-center gap-2" role="group" aria-label="Jumlah">
          <Button variant="outline" size="icon" aria-label="Kurangi" disabled={amount <= 1} onClick={() => setQuantity(amount - 1)}><Minus /></Button>
          <output className="w-10 text-center tabular-nums">{amount}</output>
          <Button variant="outline" size="icon" aria-label="Tambah" disabled={amount >= variant.maxQuantity} onClick={() => setQuantity(amount + 1)}><Plus /></Button>
          <span className="ml-auto text-muted">Total <strong className="ml-1 text-ink">{money((BigInt(variant.price) * BigInt(amount)).toString())}</strong></span>
        </div>
        <div className="mt-4 grid gap-2">
          <Button size="full" disabled={!variant.available} onClick={() => router.push(`/checkout?variant=${variant.id}&quantity=${amount}`)}>{variant.available ? "Beli sekarang" : "Stok habis"}</Button>
          <div className="flex gap-2">
            <Button variant="outline" size="full" disabled={!variant.available || shop.busy} onClick={() => void shop.add(variant.id, amount, variant.price)}><ShoppingBag />Tambah ke keranjang</Button>
            <Button variant="outline" className="size-11 shrink-0" aria-label={`Simpan ${product.name}`} aria-pressed={saved} disabled={shop.busy || !shop.wishes} onClick={() => void shop.toggleWish(product.id)}><Bookmark fill={saved ? "currentColor" : "none"} /></Button>
          </div>
        </div>
      </div>
    </div>
    <div className="px-gutter">
      <Section title="Deskripsi" text={product.description} />
      <Section title="Cara memakai" text={product.guide} />
      <Section title="Ketentuan" text={product.terms} />
    </div>
    {!!product.related.length && <section className="border-t border-line pt-5"><h2 className="px-gutter text-[17px]">Produk terkait</h2>
      <div className={gridStyle}>{product.related.map(p => <ProductCard key={p.id} product={p} />)}</div></section>}
  </>;
}

/** Halaman dirender server jika API terjangkau. Jika tidak, browser mencoba lagi dan menampilkan alasannya. */
export function ProductView({ slug, initial }: { slug: string; initial: Product | null }) {
  const [product, setProduct] = useState(initial);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const { revision } = useShop();
  useEffect(() => {
    if (product) return;
    let active = true;
    catalog.product(slug).then(p => { if (active) setProduct(p); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [attempt, product, slug]);
  useEffect(() => {
    if (!revision) return;
    let active = true;
    catalog.product(slug).then(p => { if (active) setProduct(p); }).catch(e => {
      // Produk yang ditarik dari toko tetap terbaca, tetapi tidak bisa dibeli.
      if (active && e instanceof ApiError && e.code === "NOT_FOUND") setProduct(p => p && { ...p, available: false, stock: 0, variants: p.variants.map(v => ({ ...v, available: false, stock: 0, maxQuantity: 0 })) });
    });
    return () => { active = false; };
  }, [revision, slug]);
  return <ShopShell>
    <p className="screen-line px-gutter py-3 font-mono text-xs"><Link className="text-muted hover:text-ink" href="/"><ArrowLeft />Katalog</Link></p>
    {product ? <Detail key={product.id} product={product} /> : error ? (
      <section className="flex flex-col items-center gap-3.5 px-4 py-16 text-center"><CloudOff className="size-[38px] stroke-[1.4]" /><h1 className="text-[18px] font-semibold">Produk belum bisa dimuat</h1>
        <p role="alert" className="text-muted">{error}</p><Button onClick={() => { setError(""); retry(n => n + 1); }}>Coba lagi</Button></section>
    ) : <p role="status" className="p-gutter">Memuat produk…</p>}
  </ShopShell>;
}
