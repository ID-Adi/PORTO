"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Clock3 } from "lucide-react";
import { api, money, variantsForCart, type Method, type Variant, type Preview } from "@/lib/billing";
import { useCollection } from "@/hooks/use-collection";
import { Cover } from "../catalog/cover";
import { Button } from "../ui/button";
import { input, link, panel, Row, split, useEmail } from "./layout";

type Selection = { quantity?: number; variantId?: number; emails?: string[] };
const categories: Record<string,string> = { QRIS: "QRIS", E_WALLET: "Dompet digital", VIRTUAL_ACCOUNT: "Virtual account", RETAIL: "Gerai ritel" };

export function Checkout() {
  const cart = useCollection("pawa-shop-cart");
  const email = useEmail();
  const [choices, setChoices] = useState<Record<string, Selection>>({});
  const [options, setOptions] = useState<{ methods: Method[]; variants: Variant[] }>();
  const [method, choose] = useState(0);
  const [voucher, setVoucher] = useState("");
  const [quote, setQuote] = useState<{ key: string; bill?: Preview; error?: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ key: string; id: string } | null>(null);
  const submitting = useRef(false);
  useEffect(() => {
    Promise.all([api<Method[]>("payment-methods"), variantsForCart()]).then(([methods, variants]) => {
      setOptions({ methods, variants });
      choose(methods[0]?.id ?? 0);
    }).catch(e => setError(e.message));
  }, []);
  const items = cart.items.filter(item => item.price > 0).map(item => {
    const variants = options?.variants.filter(v => v.slug === item.id) ?? [];
    const choice = choices[item.id];
    const variant = variants.find(v => v.id === choice?.variantId) ?? variants[0];
    const quantity = choice?.quantity ?? 1;
    const activationEmails = variant?.requiresEmailActivation ?
      Array.from({ length: quantity }, (_, i) => choice?.emails?.[i] ?? email) : [];
    return { item, variant, variants, quantity, activationEmails };
  });
  function update(slug: string, props: Selection) {
    setChoices(prev => ({ ...prev, [slug]: { ...prev[slug], ...props } }));
    setError("");
  }
  const key = items.length && method && items.every(i => i.variant) ? JSON.stringify({
    paymentMethodId: method, voucherCode: voucher.trim(),
    lines: items.map(i => ({ productVariantId: i.variant.id, quantity: i.quantity, activationEmails: i.activationEmails })),
  }) : "";
  useEffect(() => {
    if (!key) return;
    let current = true;
    const timer = setTimeout(() => {
      api<Preview>("checkout/preview", JSON.parse(key)).then(bill => {
        if (current) setQuote({ key, bill });
      }).catch(e => { if (current) setQuote({ key, error: e.message }); });
    }, 280);
    return () => { current = false; clearTimeout(timer); };
  }, [key]);
  const bill = key === quote?.key ? quote.bill : null;
  async function pay() {
    if (!bill || submitting.current) return;
    submitting.current = true;
    setError("");
    setBusy(true);
    try {
      // Store only an opaque request key. A network retry after reload must reference the same invoice.
      const bytes = new TextEncoder().encode(email + "\n" + key);
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const storageKey = "shop-request-" + Array.from(digest, n => n.toString(16).padStart(2, "0")).join("");
      if (pending.current?.key !== key) {
        let prior: string | null = null;
        try { prior = sessionStorage.getItem(storageKey); } catch { /* use memory */ }
        pending.current = { key, id: prior || crypto.randomUUID() };
        try { sessionStorage.setItem(storageKey, pending.current.id); } catch { /* use memory */ }
      }
      const saved = await api<{ invoiceNumber: string }>("checkout", { ...JSON.parse(key), idempotencyKey: pending.current.id });
      try { sessionStorage.removeItem(storageKey); } catch { /* unavailable */ }
      cart.remove(items.map(i => i.item.id));
      window.location.replace("/payment/" + encodeURIComponent(saved.invoiceNumber));
    } catch (e) {
      setError((e as Error).message);
      submitting.current = false;
      setBusy(false);
    }
  }
  if (!options) return <p role="status">{error || "Memuat metode pembayaran…"}</p>;
  if (!items.length) return <p>Keranjang produk berbayar kosong. <Link className={link} href="/">Buka katalog</Link></p>;
  return (
    <form className={split} onSubmit={e => { e.preventDefault(); void pay(); }}>
      <fieldset disabled={busy} className="grid min-w-0 gap-4">
        <section className={panel}>
          <h2 className="text-xl">Detail produk</h2>
          {items.map(({ item, variant, variants, quantity, activationEmails }) => (
            <div key={item.id} className="mt-4 border-t border-line pt-4">
              <div className="flex items-center gap-3"><Cover product={item} thumbnail />
                <div><h3 className="font-semibold">{item.name}</h3><p className="mt-1 text-muted">{variant ? money(variant.price) + " / unit" : "Tidak tersedia"}</p></div>
              </div>
              {variant && <div className="mt-3 flex gap-3">
                <label className="grid min-w-0 flex-1 gap-1">Varian
                  <select className={input} value={variant.id} onChange={e => update(item.id, { variantId: +e.target.value })}>
                    {variants.map(v => <option key={v.id} value={v.id}>{v.variant}</option>)}
                  </select>
                </label>
                <label className="grid gap-1">Jumlah
                  <input className={input + " w-[76px]"} type="number" min={1} max={100} value={quantity}
                    onChange={e => update(item.id, { quantity: Math.max(1, Math.min(100, Math.trunc(+e.target.value))) })} />
                </label>
              </div>}
              {activationEmails.map((value, i) => <label className="mt-2 grid gap-1" key={i}>Email aktivasi {i+1}
                <input type="email" className={input} required value={value} onChange={e => update(item.id, {
                  emails: activationEmails.map((v,j) => j === i ? e.target.value : v),
                })} /></label>)}
              <button type="button" className="mt-2 text-xs text-muted underline" onClick={() => cart.toggle(item.id)}>Hapus</button>
            </div>
          ))}
          {cart.items.some(i => !i.price) && <p className="mt-3 text-muted">Produk gratis tetap di keranjang dan bisa diambil terpisah.</p>}
        </section>
        <section className={panel}>
          <h2 className="text-xl">Metode pembayaran</h2>
          {!options.methods.length && <p className="mt-3">Belum ada metode yang aktif.</p>}
          {Object.entries(categories).map(([category, title]) => {
            const group = options.methods.filter(m => m.category === category);
            return group.length ? <div key={category}>
              <h3 className="mt-5 mb-2 font-mono text-xs text-muted">{title}</h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {group.map(m => <label key={m.id} className="flex cursor-pointer items-center gap-2 border border-stroke p-2.5 text-[13px] has-checked:border-ink has-checked:bg-subtle">
                  <input type="radio" name="method" className="accent-ink" checked={method === m.id} onChange={() => { choose(m.id); setError(""); }} />{m.name}
                </label>)}
              </div>
            </div> : null;
          })}
        </section>
      </fieldset>
      <section className={panel + " md:sticky md:top-5"}>
        <h2 className="text-xl">Ringkasan pembayaran</h2>
        <label className="my-5 grid gap-1.5">Voucher
          <input className={input} disabled={busy} value={voucher} onChange={e => { setVoucher(e.target.value); setError(""); }} placeholder="Kode voucher (opsional)" />
        </label>
        {bill && <>
          <Row name="Subtotal">{money(bill.subtotal)}</Row>
          <Row name="Diskon">−{money(bill.discount)}</Row>
          <Row name="Biaya admin">{money(bill.customerFee)}</Row>
          <div className="mt-3 border-t border-line pt-3"><Row name="Total"><strong>{money(bill.totalAmount)}</strong></Row></div>
        </>}
        {key && quote?.key !== key && <p role="status">Menghitung total…</p>}
        <p role="alert" className="my-3">{error || (quote?.key === key && quote.error)}</p>
        <Button size="full" type="submit" disabled={busy || !bill} className="disabled:cursor-not-allowed disabled:opacity-50">
          {busy ? "Membuat invoice…" : "Bayar"} <ArrowRight />
        </Button>
        {!!method && <p className="mt-3 flex items-center gap-2 text-xs text-muted"><Clock3 />Simulasi · Batas waktu {options.methods.find(m => m.id === method)?.expirationMinutes} menit</p>}
      </section>
    </form>
  );
}
