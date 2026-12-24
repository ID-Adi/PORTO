"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Clock3 } from "lucide-react";
import { api, ApiError, money, type Method, type Preview } from "@/lib/billing";
import { catalog, type Cart } from "@/lib/catalog";
import { useShop } from "@/context/shop";
import { CartRows } from "../cart/cart-panel";
import { Cover } from "../catalog/cover";
import { Button } from "../ui/button";
import { input, link, panel, Row, split, useEmail } from "./layout";

const categories: Record<string,string> = { QRIS: "QRIS", E_WALLET: "Dompet digital", VIRTUAL_ACCOUNT: "Virtual account", RETAIL: "Gerai ritel", BANK_TRANSFER: "Transfer bank" };
const positive = (value: string | null) => value && /^[1-9]\d{0,9}$/.test(value) ? +value : null;

export function Checkout() {
  const shop = useShop(), params = useSearchParams();
  const email = useEmail();
  // Beli langsung memakai satu baris dari URL dan tidak menyentuh isi keranjang.
  const variant = positive(params.get("variant")), quantity = Math.min(100, positive(params.get("quantity")) ?? 1);
  const [direct, setDirect] = useState<Cart>();
  const [emails, setEmails] = useState<Record<number, string[]>>({});
  const [methods, setMethods] = useState<Method[]>();
  const [method, choose] = useState(0);
  const [voucher, setVoucher] = useState("");
  const [quote, setQuote] = useState<{ key: string; bill?: Preview; error?: string }>();
  const [revision, requote] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ key: string; id: string } | null>(null);
  const submitting = useRef(false);
  useEffect(() => {
    api<Method[]>("payment-methods").then(list => {
      setMethods(list);
      choose(list[0]?.id ?? 0);
    }).catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    if (variant) catalog.validate([{ variantId: variant, quantity, seenPrice: null }]).then(setDirect).catch(e => setError(e.message));
  }, [variant, quantity, shop.revision]);
  const cart = variant ? direct : shop.cart;
  const items = (cart?.rows ?? []).map(row => ({ row, activationEmails: row.requiresEmailActivation
    ? Array.from({ length: row.quantity }, (_, i) => emails[row.variantId]?.[i] ?? email) : [] }));
  const key = cart?.ready && method ? JSON.stringify({
    paymentMethodId: method, voucherCode: voucher.trim(),
    lines: items.map(i => ({ productVariantId: i.row.variantId, quantity: i.row.quantity, activationEmails: i.activationEmails })),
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
  }, [key, revision, shop.revision]);
  const bill = key === quote?.key ? quote.bill : null;
  // Quote dihitung ulang sebelum masa berlakunya habis supaya total di layar selalu bisa dibayar.
  const expiry = bill?.expiresAt;
  useEffect(() => {
    if (!expiry) return;
    const timer = setTimeout(() => requote(n => n + 1), Math.max(5000, Date.parse(expiry) - Date.now() - 10000));
    return () => clearTimeout(timer);
  }, [expiry]);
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
      const saved = await api<{ invoiceNumber: string }>("checkout", { ...JSON.parse(key), quoteId: bill.quoteId, idempotencyKey: pending.current.id });
      try { sessionStorage.removeItem(storageKey); } catch { /* unavailable */ }
      if (!variant) await shop.remove(items.map(i => i.row.variantId));
      window.location.replace("/payment/" + encodeURIComponent(saved.invoiceNumber));
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && ["PRICE_CHANGED", "QUOTE_EXPIRED", "QUOTE_INVALID", "UNAVAILABLE"].includes(e.code)) {
        setQuote(undefined);
        requote(n => n + 1);
        void shop.refresh();
      }
      submitting.current = false;
      setBusy(false);
    }
  }
  if (!methods || !cart) return <p role="status">{error || shop.error || "Memuat checkout…"}</p>;
  if (!items.length) return <p>Keranjang masih kosong. <Link className={link} href="/">Buka katalog</Link></p>;
  return (
    <form className={split} onSubmit={e => { e.preventDefault(); void pay(); }}>
      <fieldset disabled={busy} className="grid min-w-0 gap-4">
        <section className={panel}>
          <h2 className="text-xl">Detail produk</h2>
          {!variant ? <CartRows rows={cart.rows} /> : cart.rows.map(row => <div key={row.variantId} className="mt-4 flex items-center gap-3 border-t border-line pt-4">
            <Cover src={row.thumbnail} className="w-1/5 shrink-0" />
            <div className="min-w-0"><h3 className="font-semibold wrap-anywhere">{row.name}</h3><p className="mt-1 text-muted">{row.variant} × {row.quantity}</p><p>{row.price && money(row.price)}</p>
              {row.status !== "OK" && <p role="alert">Produk ini sedang tidak tersedia dalam jumlah tersebut. {row.slug && <Link className={link} href={"/products/" + row.slug}>Ubah pilihan</Link>}</p>}</div>
          </div>)}
          {items.map(({ row, activationEmails }) => activationEmails.length > 0 && <div key={row.variantId} className="mt-4 border-t border-line pt-4">
            <h3 className="font-semibold">Email aktivasi · {row.name}</h3>
            {activationEmails.map((value, i) => <label className="mt-2 grid gap-1" key={i}>Unit {i + 1}
              <input type="email" className={input} required maxLength={254} value={value} onChange={e => {
                setEmails(prev => ({ ...prev, [row.variantId]: activationEmails.map((v, j) => j === i ? e.target.value : v) }));
                setError("");
              }} /></label>)}
          </div>)}
        </section>
        <section className={panel}>
          <h2 className="text-xl">Metode pembayaran</h2>
          {!methods.length && <p className="mt-3">Belum ada metode yang aktif.</p>}
          {Object.entries(categories).map(([category, title]) => {
            const group = methods.filter(m => m.category === category);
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
        {!!method && <p className="mt-3 flex items-center gap-2 text-xs text-muted"><Clock3 />Batas waktu {methods.find(m => m.id === method)?.expirationMinutes} menit</p>}
      </section>
    </form>
  );
}
