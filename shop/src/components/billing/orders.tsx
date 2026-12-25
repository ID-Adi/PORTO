"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, Check, Copy, Download, ExternalLink, RefreshCw } from "lucide-react";
import { encode } from "uqr";
import { api, downloadFile, downloadInvoice, NetworkFailure, label, localDate, methodName, money, orderHint, orderTabs, remaining, type DeliveryFile, type Detail, type Listed, type OrderTab, type Secret, type Unit } from "@/lib/billing";
import { Cover } from "../catalog/cover";
import { Button } from "../ui/button";
import { LinkedText } from "../ui/linked-text";
import { input, link, panel, Row, split } from "./layout";

const action = "flex h-11 items-center justify-center px-[15px] font-medium whitespace-nowrap sm:h-[38px] ";

function OrderCard({ order }: { order: Listed }) {
  const waiting = order.status === "WAITING_PAYMENT";
  const [first, ...rest] = order.items;
  const active = !["COMPLETED", "CANCELLED", "EXPIRED", "FAILED", "REFUNDED"].includes(order.status);
  return <li className="border border-line bg-paper">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3 sm:px-6">
      <span className="text-[13px] text-muted">{localDate(order.createdAt)}</span>
      <span className={"flex items-center gap-2 text-[13px] font-medium " + (active ? "" : "text-muted")}>
        <span aria-hidden className={"size-1.5 " + (waiting ? "bg-accent" : active ? "bg-ink" : "bg-stroke")} />{label(order.status)}
      </span>
    </div>
    <div className="flex items-start gap-4 px-4 py-4 sm:px-6">
      <Cover src={first?.thumbnail ?? null} className="w-24 shrink-0 border border-line sm:w-28" />
      <div className="min-w-0 flex-1">
        <h2 className="text-base wrap-anywhere">{first?.name ?? "Pesanan"}</h2>
        {first && <p className="text-muted">{first.variant} × {first.quantity}</p>}
        {rest.length > 0 && <p className="mt-1 text-[13px] text-muted">dan {rest.length} produk lain</p>}
      </div>
    </div>
    <p className="mx-4 bg-subtle p-3 text-[13px] leading-relaxed sm:mx-6">{orderHint(order)}</p>
    <div className="flex flex-wrap items-end justify-between gap-4 px-4 py-4 sm:px-6">
      <div><p className="text-[13px] text-muted">Total</p><strong>{money(order.total)}</strong></div>
      <div className="flex w-full gap-2 sm:w-auto">
        <Link className={action + "flex-1 sm:flex-none border border-stroke hover:bg-subtle"} href={"/orders/" + order.invoiceNumber}>Lihat pesanan</Link>
        {waiting && <Link className={action + "flex-1 sm:flex-none bg-ink text-paper hover:bg-ink/85"} href={"/payment/" + order.invoiceNumber}>Bayar sekarang</Link>}
      </div>
    </div>
    <p className="border-t border-line px-4 py-3 font-mono text-xs wrap-anywhere text-muted sm:px-6">{order.invoiceNumber}</p>
  </li>;
}

const pageSize = 10;
export function Orders() {
  const query = useSearchParams();
  const tab: OrderTab = orderTabs.find(t => t.id === query.get("tab"))?.id ?? "all";
  const offset = Math.max(0, (Number.parseInt(query.get("page") ?? "1") || 1) - 1) * pageSize;
  const [counts, setCounts] = useState<Record<OrderTab, number>>();
  const [revision, refresh] = useState(0);
  const view = [tab, offset, revision].join();
  const [result, setResult] = useState<{ orders?: Listed[]; error?: string; view: string }>();
  useEffect(() => {
    let active = true;
    api<Listed[]>(`orders?limit=${pageSize}&offset=${offset}${tab === "all" ? "" : "&tab=" + tab}`)
      .then(orders => { if (active) setResult({ orders, view }); })
      .catch(e => { if (active) setResult({ error: e.message, view }); });
    // Jumlah per tab hanya pelengkap. Daftar tetap tampil bila gagal dimuat.
    api<Record<OrderTab, number>>("order-counts").then(n => { if (active) setCounts(n); }).catch(() => {});
    return () => { active = false; };
  }, [offset, tab, view]);
  const current = result?.view === view ? result : undefined;
  const rows = current?.orders;
  const href = (id: OrderTab, page = 1) => "/orders?" + new URLSearchParams({ ...(id !== "all" && { tab: id }), ...(page > 1 && { page: String(page) }) });
  const page = offset / pageSize + 1;
  const more = rows?.length === pageSize && (!counts || counts[tab] > offset + pageSize);
  return <>
    <nav aria-label="Status pesanan" className="mb-4 flex overflow-x-auto border border-line bg-paper">
      {orderTabs.map(({ id, name }) => <Link key={id} href={href(id)} scroll={false} aria-current={id === tab ? "page" : undefined}
        className="h-12 flex-1 shrink-0 justify-center border-b-2 border-transparent px-4 whitespace-nowrap text-muted -outline-offset-2! hover:text-ink aria-[current]:border-accent aria-[current]:font-semibold aria-[current]:text-ink">
        {name}{!!counts?.[id] && <span className="font-mono text-xs font-normal tabular-nums">{counts[id]}</span>}
      </Link>)}
    </nav>
    {!current && <p role="status" className={panel}>Memuat pesanan…</p>}
    {current?.error && <p role="alert" className={panel}>{current.error} <button className={link} onClick={() => refresh(n => n+1)}>Coba lagi</button></p>}
    {rows && !rows.length && <section className={panel + " py-12 text-center sm:py-16"}>
      <p className="mb-5 text-muted">{offset ? "Tidak ada pesanan lagi di halaman ini." : tab === "all" ? "Belum ada pesanan." : "Tidak ada pesanan dengan status ini."}</p>
      <Link className={action + "mx-auto w-fit bg-ink text-paper hover:bg-ink/85"} href={tab === "all" && !offset ? "/" : href(offset ? tab : "all")}>
        {offset ? "Ke halaman pertama" : tab === "all" ? "Mulai belanja" : "Lihat semua pesanan"}</Link>
    </section>}
    {!!rows?.length && <ul className="grid gap-4">{rows.map(order => <OrderCard key={order.id} order={order} />)}</ul>}
    {(page > 1 || more) && !!rows?.length && <div className="mt-4 flex items-center justify-between">
      {page > 1 ? <Link className={action + "border border-stroke hover:bg-subtle"} href={href(tab, page - 1)}>Sebelumnya</Link> : <span />}
      <span className="text-[13px] text-muted">Halaman {page}</span>
      {more ? <Link className={action + "border border-stroke hover:bg-subtle"} href={href(tab, page + 1)}>Berikutnya</Link> : <span />}
    </div>}
  </>;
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
      <code className="min-w-0 whitespace-pre-wrap">{secret?.deliveredKey ?? unit.maskedKey ?? "Petunjuk aktivasi tersedia"}</code>
      <span className="flex gap-3">{secret?.deliveredKey && <Clipboard value={secret.deliveredKey} title="lisensi" />}
        <button className="text-xs underline" disabled={busy} onClick={() => secret ? setSecret(undefined) : void reveal()}>{busy ? "Membuka…" : secret ? "Sembunyikan" : "Tampilkan"}</button></span>
    </div>}
    {secret?.activationInstructions.filter(v => typeof v === "string").map((s, i) => <span key={i}>{String(s)}</span>)}
    {error && <p role="alert">{error}</p>}
  </div>;
}

function Files({ files }: { files: DeliveryFile[] }) {
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState("");
  async function get(file: DeliveryFile) {
    setBusy(file.id);
    try { await downloadFile(file); setError(""); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(0); }
  }
  return <div className="mt-3 grid gap-2 bg-subtle p-3">
    <span className="text-[13px] text-muted">File dari PAWA Shop</span>
    <ul className="grid gap-2">{files.map(f => <li key={f.id} className="flex min-w-0 items-center justify-between gap-3">
      <span className="min-w-0 wrap-anywhere">{f.name} <span className="text-xs whitespace-nowrap text-muted">{f.size < 1048576 ? Math.max(1, Math.round(f.size / 1024)) + " KB" : (f.size / 1048576).toFixed(1).replace(".", ",") + " MB"}</span></span>
      <button type="button" className="min-h-11 shrink-0 text-xs underline sm:min-h-0" aria-label={"Unduh " + f.name} disabled={busy > 0} onClick={() => void get(f)}><Download />{busy === f.id ? "Mengunduh…" : "Unduh"}</button>
    </li>)}</ul>
    {error && <p role="alert">{error}</p>}
  </div>;
}

function InvoiceButton({ invoice }: { invoice: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function get() {
    setBusy(true);
    try { await downloadInvoice(invoice); setError(""); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="mt-4 border-t border-line pt-4">
    <Button size="full" variant="outline" disabled={busy} onClick={() => void get()}><Download />{busy ? "Menyiapkan…" : "Unduh invoice"}</Button>
    {error && <p role="alert" className="mt-2">{error}</p>}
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
        {mode === "order" && item.files.length > 0 && <Files files={item.files} />}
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
      {["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(data.paymentStatus) && <InvoiceButton invoice={invoiceNumber} />}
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
