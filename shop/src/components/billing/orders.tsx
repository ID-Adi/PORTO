"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import { encode } from "uqr";
import { api, NetworkFailure, label, localDate, methodName, money, remaining, type Detail, type Secret, type Summary, type Unit } from "@/lib/billing";
import { Button } from "../ui/button";
import { LinkedText } from "../ui/linked-text";
import { input, link, panel, Row, split } from "./layout";

export function Orders() {
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<{ orders?: Summary[]; error?: string; offset: number }>();
  useEffect(() => {
    let active = true;
    api<Summary[]>("orders?limit=10&offset=" + offset).then(orders => {
      if (active) setResult({ orders, offset });
    }).catch(e => { if (active) setResult({ error: e.message, offset }); });
    return () => { active = false; };
  }, [offset]);
  const rows = result?.orders;
  if (result?.offset !== offset || !rows) return <p>{result?.error || "Memuat pesanan…"}</p>;
  return <section className={panel}>
    {!rows.length && <p>Belum ada pesanan di halaman ini. <Link className={link} href="/">Buka katalog</Link></p>}
    {rows.map(order => (
      <Link className="flex w-full flex-wrap items-center justify-between gap-3 border-b border-line py-4 hover:bg-subtle"
        key={order.id} href={"/orders/" + order.invoiceNumber}>
        <div className="min-w-0">
          <p className="mb-1 font-mono text-xs wrap-anywhere">{order.invoiceNumber}</p>
          <span className="text-muted">{localDate(order.createdAt)}</span>
        </div>
        <div className="flex items-center gap-4">
          <div><strong>{money(order.total)}</strong><p className="text-xs text-muted">{label(order.status)}</p></div><ArrowRight />
        </div>
      </Link>
    ))}
    <div className="mt-4 flex justify-between">
      <Button variant="outline" disabled={!offset} className="disabled:opacity-40" onClick={() => setOffset(offset - 10)}>Sebelumnya</Button>
      <Button variant="outline" disabled={rows.length < 10} className="disabled:opacity-40" onClick={() => setOffset(offset + 10)}>Berikutnya</Button>
    </div>
  </section>;
}

function Clipboard({ value, title }: { value: string; title: string }) {
  const [note, setNote] = useState("");
  return <button aria-label={"Salin " + title} type="button" className="text-xs text-muted" onClick={async () => {
    try { await navigator.clipboard.writeText(value); setNote("Disalin"); }
    catch { setNote("Salin manual"); }
    setTimeout(() => setNote(""), 2000);
  }}>{note === "Disalin" ? <Check /> : <Copy />}{note || "Salin"}</button>;
}

/** Selalu hitam di atas putih, juga di tema gelap, supaya terbaca kamera. */
function QrCode({ value, total }: { value: string; total: string }) {
  const { size, path } = useMemo(() => {
    const { data, size } = encode(value, { ecc: "M", border: 4 });
    return { size, path: data.flatMap((row, y) => row.flatMap((dark, x) => dark ? [`M${x} ${y}h1v1h-1z`] : [])).join("") };
  }, [value]);
  return <figure className="my-4 text-center">
    <svg role="img" aria-label={"Kode QRIS untuk membayar " + money(total)} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="mx-auto w-full max-w-72 border border-line">
      <rect width={size} height={size} fill="#fff" /><path d={path} fill="#000" />
    </svg>
    <figcaption className="mt-3 text-xs leading-relaxed text-muted">Scan dengan m-banking atau e-wallet. Bila membayar dari HP ini, simpan tangkapan layar lalu unggah dari galeri di aplikasi pembayaranmu.</figcaption>
  </figure>;
}

/** Isi hanya tampil selama waktu bayar masih ada. */
function Countdown({ expires, server, received, children }: { expires: string; server: string; received: number; children?: ReactNode }) {
  const [now, tick] = useState(received);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const clock = remaining(expires, server, Math.max(0, now - received));
  return <><div className="my-5 border-y border-line bg-subtle p-4 text-center">
    <p className="text-xs text-muted">Sisa waktu pembayaran</p>
    <div className="my-1 font-mono text-3xl tracking-tight">{clock}</div>
    <p className="text-xs">{clock === "00:00:00" ? "Menunggu konfirmasi gateway" : localDate(expires)}</p>
  </div>{clock !== "00:00:00" && children}</>;
}

/** Kunci diambil per unit atas permintaan pembeli. Nilainya hanya ada di memori halaman ini. */
function Delivery({ unit }: { unit: Unit }) {
  const [secret, setSecret] = useState<Secret>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function reveal() {
    setBusy(true);
    try { setSecret(await api<Secret>("deliveries/" + unit.id + "/reveal", {})); setError(""); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="mt-3 grid gap-2 bg-subtle p-3 wrap-anywhere">
    <div className="flex items-center justify-between gap-3 text-[13px] text-muted"><span>Unit {unit.unit}</span><span>{label(unit.status)}</span></div>
    {unit.activationEmail && <span>Aktivasi ke {unit.activationEmail}</span>}
    {unit.activationEta && unit.status !== "DELIVERED" && <span className="text-muted">Perkiraan {unit.activationEta}</span>}
    {(unit.maskedKey || unit.hasInstructions) && <div className="flex flex-wrap items-center justify-between gap-3">
      <code>{secret?.deliveredKey ?? unit.maskedKey ?? "Petunjuk aktivasi tersedia"}</code>
      <span className="flex gap-3">{secret?.deliveredKey && <Clipboard value={secret.deliveredKey} title="lisensi" />}
        <button className="text-xs underline" disabled={busy} onClick={() => secret ? setSecret(undefined) : void reveal()}>{busy ? "Membuka…" : secret ? "Sembunyikan" : "Tampilkan"}</button></span>
    </div>}
    {secret?.activationInstructions.filter(v => typeof v === "string").map((s, i) => <span key={i}>{String(s)}</span>)}
    {error && <p role="alert">{error}</p>}
  </div>;
}

const scenarios = {
  SUCCESS: "Pembayaran berhasil", PENDING: "Masih menunggu", FAILED: "Pembayaran gagal", EXPIRED: "Kedaluwarsa",
  CANCELLED: "Dibatalkan", REFUNDED: "Pengembalian dana", DUPLICATE: "Webhook ganda", INVALID_SIGNATURE: "Tanda tangan salah",
  INVALID_AMOUNT: "Nominal salah", TIMEOUT: "Gateway timeout", LATE: "Pembayaran terlambat",
  SUPPLIER_FAILURE: "Supplier gagal", INSUFFICIENT_BALANCE: "Saldo supplier kurang",
};
function Simulator({ paid, run }: { paid: boolean; run: (choice: string) => void }) {
  const [choice, setChoice] = useState(paid ? "REFUNDED" : "SUCCESS");
  return <div className="mt-5 grid min-w-0 gap-2 border-t border-dashed border-stroke pt-4">
    <label className="grid gap-2 font-mono text-xs">Simulator · Tanpa uang asli
      <select className={input} value={choice} onChange={e => setChoice(e.target.value)}>
        {Object.entries(scenarios).filter(([key]) => paid === (key === "REFUNDED")).map(([key,name]) =>
          <option key={key} value={key}>{name}</option>)}
      </select>
    </label>
    <Button variant="outline" size="full" onClick={() => run(choice)}>Jalankan simulasi</Button>
  </div>;
}

export function Transaction({ mode }: { mode: "payment" | "success" | "order" }) {
  const { invoiceNumber } = useParams<{ invoiceNumber: string }>();
  const router = useRouter();
  const path = "orders/" + encodeURIComponent(invoiceNumber);
  const [snapshot, setSnapshot] = useState<{ data: Detail; received: number }>();
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [failure, setFailure] = useState("");
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let wait = 2500;
    async function load() {
      try {
        const data = await api<Detail>(path);
        if (!active) return;
        setSnapshot({ data, received: Date.now() });
        setFailure("");
        if (mode === "payment" && data.paymentStatus === "PAID") {
          router.replace("/payment/" + encodeURIComponent(invoiceNumber) + "/success");
          return;
        }
        if (!["WAITING_PAYMENT","PROCESSING","PARTIALLY_COMPLETED"].includes(data.status)
          && !data.refunds.some(r => ["REQUESTED","APPROVED","PROCESSING"].includes(r.status))) return;
      } catch (err) {
        if (!active) return;
        setFailure((err as Error).message);
        if (!(err instanceof NetworkFailure)) return;
      }
      timer = setTimeout(load, wait);
      wait = Math.min(20000, Math.round(wait * 1.6));
    }
    void load();
    return () => { active = false; clearTimeout(timer); };
  }, [invoiceNumber, mode, path, revision, router]);

  async function action(endpoint: string, body = {}) {
    setBusy(true);
    setNote("");
    try {
      const result = await api<{ status?: string }>(endpoint, body);
      if (result.status === "REJECTED") setNote("Verifikasi ditolak. Periksa nominal dan identitas pembayaran.");
      else if (result.status === "RETRY") setNote("Gateway belum merespons. Pemeriksaan akan diulang.");
      else if (result.status === "APPROVED") setNote("Refund masuk antrean.");
      else setNote("Status diperiksa.");
    } catch (err) { setNote((err as Error).message); }
    finally { setBusy(false); refresh(n => n+1); }
  }

  if (failure && !snapshot) return <p role="alert">{failure} <button className={link} onClick={() => refresh(n => n+1)}>Coba lagi</button></p>;
  if (!snapshot || snapshot.data.invoiceNumber !== invoiceNumber) return <p>Memeriksa invoice…</p>;
  const { data, received } = snapshot;
  const p = data.payment;
  const waiting = data.status === "WAITING_PAYMENT";
  const paid = data.paymentStatus === "PAID";
  return <div className={split}>
    {failure && <p role="alert" className="border-l-2 border-accent bg-subtle p-3 md:col-span-2">{failure} Data di bawah mungkin belum terbaru. <button className={link} onClick={() => refresh(n => n+1)}>Muat ulang</button></p>}
    <section className={panel}>
      <p className="font-mono text-xs wrap-anywhere text-muted">{invoiceNumber}</p>
      <h2 className="mt-3 mb-4 text-2xl">{paid && mode === "success" ? "Pembayaran berhasil" : label(data.status)}</h2>
      <Row name="Pembayaran">{label(data.paymentStatus)}</Row>
      <Row name="Pesanan">{label(data.status)}</Row>
      {data.status === "MANUAL_REVIEW" && <p className="my-3 border-l-2 border-accent bg-subtle p-3">Pembayaran sudah diterima. Tim PAWA sedang menyiapkan pesananmu. Jangan bayar ulang.</p>}
      {data.lines.map((item, index) => <div key={index} className="mt-4 border-t border-line pt-4">
        <h3 className="font-semibold">{item.name}</h3>
        <p className="text-muted">{item.variant} × {item.quantity} · {label(item.status)}</p>
        <p className="mt-1">{money(item.subtotal)}</p>
        {item.quantity > 1 && <p className="mt-1 text-[13px] text-muted">{item.delivered} dari {item.quantity} unit terkirim{item.refunded > 0 && `, ${item.refunded} unit direfund`}</p>}
        {mode === "order" && item.deliveries.map(unit => <Delivery key={unit.id} unit={unit} />)}
        {mode === "order" && item.guide && <details className="mt-3"><summary className="cursor-pointer font-medium">Cara memakai</summary><p className="mt-2 leading-relaxed wrap-anywhere whitespace-pre-line text-muted"><LinkedText text={item.guide} /></p></details>}
        {mode === "order" && item.terms && <details className="mt-2"><summary className="cursor-pointer font-medium">Ketentuan</summary><p className="mt-2 leading-relaxed wrap-anywhere whitespace-pre-line text-muted"><LinkedText text={item.terms} /></p></details>}
      </div>)}
      {data.refunds.map((r,i) => <Row key={i} name={"Refund · " + label(r.status)}>{money(r.amount)}</Row>)}
      {mode === "order" && <section className="mt-5 border-t border-line pt-4"><h3 className="mb-2 font-semibold">Riwayat</h3>
        <ol className="grid gap-1.5">{data.timeline.map((t, i) => <li key={i} className="flex flex-wrap justify-between gap-x-3"><span>{label(t.status)}</span><time className="text-muted" dateTime={t.at}>{localDate(t.at)}</time></li>)}</ol></section>}
      {mode === "order" && data.support && <p className="mt-4 text-muted">Butuh bantuan? Kirim nomor pesanan ke <a className={link} href={"mailto:" + data.support}>{data.support}</a>. Jangan sertakan kunci lisensi.</p>}
      {mode !== "order" && <Link className={link + " mt-5"} href={"/" + path}>Detail pesanan <ArrowRight /></Link>}
      {mode === "order" && waiting && <Link className={link + " mt-5"} href={"/payment/" + invoiceNumber}>Buka pembayaran <ArrowRight /></Link>}
    </section>
    {p && <fieldset disabled={busy} className={panel + " disabled:opacity-70"}>
      <Row name="Metode">{methodName(p.method)}</Row>
      <Row name="Subtotal">{money(data.subtotal)}</Row>
      <Row name="Diskon">−{money(data.discount)}</Row>
      <Row name="Biaya admin">{money(p.customerFee)}</Row>
      <Row name="Total"><strong>{money(p.totalAmount)}</strong></Row>
      {waiting && <div>
        <div className="text-right"><Clipboard value={p.totalAmount} title="nominal" /></div>
        <Countdown expires={p.expiredAt} server={data.serverTime} received={received}>
          {p.qrCode && !p.simulator && <QrCode value={p.qrCode} total={p.totalAmount} />}
        </Countdown>
        {p.qrCode && p.simulator && <Image src="/payment-demo.svg" alt="QR simulasi tanpa pembayaran" width={164} height={164} className="mx-auto border border-line" />}
        {(p.virtualAccountNumber || (p.qrCode && p.simulator)) && <div className="my-4 flex items-center justify-center gap-4">
          <code>{p.virtualAccountNumber ?? p.qrCode}</code><Clipboard value={(p.virtualAccountNumber ?? p.qrCode)!} title="nomor pembayaran" />
        </div>}
        <p className="my-4 leading-relaxed text-muted">{p.paymentInstructions}</p>
        {p.paymentUrl && <a href={p.paymentUrl} className={"mb-2 flex h-11 w-full items-center justify-center px-[15px] font-medium " + (p.qrCode ? "border border-stroke hover:bg-subtle" : "bg-ink text-paper hover:bg-ink/85")}>{p.qrCode ? "Buka di" : "Bayar di"} {new URL(p.paymentUrl).hostname.endsWith("qiospay.com") ? "QiosPay" : "DOKU"} <ExternalLink /></a>}
        <Button size="full" variant={p.paymentUrl ? "outline" : "primary"} onClick={() => action("payments/" + p.id + "/check-status")}><RefreshCw />Cek status</Button>
        {p.canCancel && <Button size="full" variant="secondary" onClick={() => {
          if (window.confirm("Batalkan pesanan ini?")) void action("orders/" + data.id + "/cancel");
        }}>Batalkan pesanan</Button>}
      </div>}
      {["FAILED","EXPIRED"].includes(data.status) && <Button className="mt-4" size="full" onClick={() => action("orders/" + data.id + "/retry-payment",
        { paymentMethodId: p.paymentMethodId, idempotencyKey: crypto.randomUUID() })}>Coba bayar lagi</Button>}
      {p.simulator && (waiting || (paid && ["COMPLETED","MANUAL_REVIEW"].includes(data.status) && !data.refunds.length)) &&
        <Simulator key={p.id + p.status} paid={paid} run={scenario => action("payments/" + p.id + "/simulate", { scenario })} />}
      <p role="status" className="mt-2 text-xs text-muted">{busy ? "Memeriksa…" : note}</p>
    </fieldset>}
  </div>;
}
