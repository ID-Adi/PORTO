import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import type { AdminOrder, AdminOrders } from "@porto/api";
import { Download, Eye, Paperclip, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { area, Badge, Bar, box, Check, compact, currency, download, Field, Filter, input, labels, link, Modal, muted, PageButtons, percent, query, request, Row, Search, Section, State, Submit, Table, useAdmin, useCan, useKey, useSave, useUrl, values, when } from "./common";

type Line = AdminOrder["lines"][number];
type Attempt = AdminOrder["attempts"][number];

function RefundForm({p,lines,fee,done}:{p:Attempt;lines:Line[];fee:string;done:()=>void}) {
  const key = useKey();
  const save = useSave(done,"Refund diajukan dan menunggu persetujuan");
  const [full,setFull] = useState(p.remaining===p.total || !p.accepted);
  const open = lines.filter(l=>l.qty>l.refunded);
  return <form className="mt-3 grid gap-3 border-t border-(--border) pt-3" onSubmit={e=>{
    e.preventDefault();
    const data = values(e.currentTarget);
    const chosen = full ? [] : open.flatMap(l=>Number(data["qty-"+l.id])>0?[{orderItemId:l.id,quantity:Number(data["qty-"+l.id]),amount:data["amount-"+l.id]}]:[]);
    save.mutate({path:"refunds",body:{paymentId:p.id,idempotencyKey:key,reason:data.reason,amount:full?p.remaining:data.amount,...(!full && {lines:chosen})}});
  }}>
    {p.accepted && p.remaining===p.total && <Check label={"Kembalikan seluruh pembayaran "+currency(p.remaining)} checked={full} onChange={e=>setFull(e.target.checked)}/>}
    {!p.accepted && <p>Pembayaran ini tidak dipakai pesanan, jadi dikembalikan penuh {currency(p.remaining)}.</p>}
    {!full && <>
      {open.map(l=><fieldset key={l.id} className="grid grid-cols-[1fr_5rem_8rem] items-end gap-2"><legend className="sr-only">{l.name}</legend>
        <span className="min-w-0 self-center">{l.name}<span className={muted+" block"}>Sisa {l.qty-l.refunded} unit · dibayar {currency((BigInt(l.subtotal)-BigInt(l.discountShare)).toString())}</span></span>
        <input name={"qty-"+l.id} aria-label={"Jumlah unit "+l.name} type="number" min={0} max={l.qty-l.refunded} defaultValue={0} className={input}/>
        <input name={"amount-"+l.id} aria-label={"Nominal "+l.name} inputMode="numeric" pattern="[1-9][0-9]*" placeholder="IDR" className={input}/></fieldset>)}
      <Field label="Total refund IDR" hint={`Sama dengan jumlah per item. Boleh ditambah biaya pelanggan paling banyak ${currency(fee)}. Sisa dana ${currency(p.remaining)}.`}><input name="amount" className={input} inputMode="numeric" required pattern="[1-9][0-9]*"/></Field></>}
    <Field label="Alasan"><input name="reason" className={input} required minLength={3} maxLength={300}/></Field>
    <Submit save={save}>Ajukan refund</Submit>
  </form>;
}

export function Payment({p,lines,fee}:{p:Attempt;lines:Line[];fee:string}) {
  const can = useCan();
  const [refund,setRefund] = useState(false);
  const check = useSave(undefined,"Status gateway diperiksa");
  return <section className={box}>
    <div className="flex flex-wrap items-center justify-between gap-2"><b>#{p.id} · {p.method} · {currency(p.total)}</b><Badge status={p.status}/></div>
    <p className={muted+" my-2 wrap-anywhere"}>{when(p.at,true)} · {p.external ?? "Belum ada referensi gateway"}</p>
    {p.reason && <Badge status={p.reason}/>}
    <div className="mt-2 flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={check.isPending} onClick={()=>check.mutate({path:"payments/"+p.id+"/reconcile",body:{}})}><RefreshCw/>Cek gateway</Button>
      {can("shop.refund.request") && ["PAID","PARTIALLY_REFUNDED"].includes(p.status) && BigInt(p.remaining)>0 && <Button size="sm" variant="outline" aria-expanded={refund} onClick={()=>setRefund(!refund)}>Refund</Button>}
    </div>
    {refund && <RefundForm p={p} lines={lines} fee={fee} done={()=>setRefund(false)}/>}
  </section>;
}

function Resolve({l}:{l:Line}) {
  const [action,choose] = useState("ATTACH");
  const save = useSave(undefined,"Tinjauan diproses");
  return <form className="mt-3 grid gap-3 rounded-lg bg-(--muted) p-3" onSubmit={e=>{
    e.preventDefault();
    const data = values(e.currentTarget);
    save.mutate({path:"order-items/"+l.id+"/resolve",body:{action,reason:data.reason,...(action==="ATTACH" && data.external && {externalOrderId:data.external}),...(action==="RETRY" && {confirmedNotPurchased:"sure" in data})}});
  }}>
    <Field label="Tindakan"><select className={input} value={action} onChange={e=>choose(e.target.value)}>
      <option value="ATTACH">Cocokkan dengan order supplier</option><option value="RETRY">Beli ulang</option><option value="CLOSE">Hentikan, lanjut ke refund</option></select></Field>
    {action==="ATTACH" && <Field label="ID order supplier" hint="Hanya membaca order yang sudah ada. Tidak membeli lagi."><input name="external" className={input} defaultValue={l.reference ?? ""} maxLength={200}/></Field>}
    {action==="RETRY" && <Check name="sure" label="Saya sudah memeriksa di supplier: order ini belum pernah dibuat"/>}
    {action==="CLOSE" && <p>Unit yang belum terkirim tidak akan dibeli. Ajukan refund setelah ini.</p>}
    <Field label="Alasan"><input name="reason" className={input} required minLength={5} maxLength={300}/></Field>
    <Submit save={save}>Terapkan</Submit>
  </form>;
}

const fileTypes = [".md",".pdf",".png",".jpg",".jpeg",".webp",".gif"], maxFiles = 5, megabyte = 1024 * 1024;
const fileSize = (n: number) => n < megabyte ? Math.max(1,Math.round(n/1024))+" KB" : (n/megabyte).toLocaleString("id-ID",{maximumFractionDigits:1})+" MB";
function rejectFiles(files: File[]) {
  const wrong = files.find(f=>!fileTypes.some(t=>f.name.toLowerCase().endsWith(t)) || !f.size || f.name.length>150);
  if (wrong) return `${wrong.name} tidak bisa dilampirkan. Gunakan file .md, .pdf atau gambar yang tidak kosong.`;
  if (files.length>maxFiles) return `Maksimal ${maxFiles} file per produk.`;
  if (files.some(f=>f.size>5*megabyte) || files.reduce((n,f)=>n+f.size,0)>8*megabyte) return "Maksimal 5 MB per file dan 8 MB seluruhnya.";
  return "";
}
const encode = (file: File) => new Promise<{name:string;content:string}>((done,fail)=>{
  const reader = new FileReader();
  reader.onload = () => done({name:file.name,content:String(reader.result).split(",")[1]});
  reader.onerror = () => fail(Error(file.name+" tidak bisa dibaca."));
  reader.readAsDataURL(file);
});

function Attach({files,change}:{files:File[];change:(files:File[])=>void}) {
  const [error,fail] = useState("");
  return <div className="grid gap-1.5"><span className="font-medium">Lampiran</span>
    {files.length>0 && <ul className="grid gap-1.5">{files.map((f,i)=><li key={i} className="flex min-w-0 items-center gap-2 rounded-lg border border-(--border) bg-(--card) py-1 pr-1 pl-2.5">
      <Paperclip className="size-3.5 shrink-0"/><span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span><span className={muted+" shrink-0"}>{fileSize(f.size)}</span>
      <Button type="button" size="icon-sm" variant="ghost" aria-label={"Hapus lampiran "+f.name} onClick={()=>{ fail(""); change(files.filter((_,n)=>n!==i)); }}><X/></Button></li>)}</ul>}
    <label className="inline-flex h-9 w-fit cursor-pointer items-center gap-2 rounded-lg border border-(--border) bg-(--card) px-3 font-medium focus-within:outline-2 focus-within:outline-(--primary) hover:bg-(--muted)">
      <Paperclip className="size-4"/>Pilih file<input type="file" multiple accept={fileTypes.join(",")} className="sr-only" onChange={e=>{
        const next = [...files,...(e.target.files ?? [])], problem = rejectFiles(next);
        e.target.value = "";
        fail(problem); if (!problem) change(next);
      }}/></label>
    {error?<p role="alert" className="text-rose-700">{error}</p>:<span className={muted}>Boleh kosong. File .md, .pdf atau gambar, maksimal {maxFiles} file dan 8 MB seluruhnya.</span>}
  </div>;
}

/** Pesanan asli. Admin membeli sendiri di supplier, lalu mengisi hasilnya per unit. */
function Fulfill({l}:{l:Line}) {
  const expected = Number((Number(l.unitCost)*l.qty).toFixed(10));
  const [closing,close] = useState(false);
  const [cost,setCost] = useState(()=>compact(expected.toFixed(10)));
  const [files,setFiles] = useState<File[]>([]);
  const save = useSave(undefined,closing?"Pengiriman dihentikan":"Produk terkirim ke pembeli");
  const paid = /^\d+([.,]\d+)?$/.test(cost.trim()) ? Number(cost.trim().replace(",",".")) : 0;
  const idr = Math.round(paid*Number(l.rate)), profit = Number(l.subtotal)-Number(l.discountShare)-Number(l.feeShare)-idr;
  const odd = paid>expected*1.5 || paid<expected/2;
  return <form className="mt-4 grid gap-4 border-t border-(--border) pt-4" onSubmit={async e=>{
    e.preventDefault();
    const data = values(e.currentTarget);
    if (closing) return save.mutate({path:"order-items/"+l.id+"/resolve",body:{action:"CLOSE",reason:data.reason}});
    try {
      save.mutate({path:"order-items/"+l.id+"/resolve",body:{action:"DELIVER",keys:Array.from({length:l.qty},(_,i)=>data["unit-"+i]),
        cost:cost.trim().replace(",","."),files:await Promise.all(files.map(encode)),...(data.external && {externalOrderId:data.external})}});
    } catch (err) { toast.error((err as Error).message); }
  }}>
    {closing?<><p>Produk tidak akan dikirim. Kembalikan dana pembeli sendiri lewat transfer.</p>
      <Field label="Alasan"><input name="reason" className={input} required minLength={5} maxLength={300}/></Field></>
    :<><p className="wrap-anywhere">Beli {l.qty} unit di {l.provider} dengan ID produk <b className="font-mono">{l.product}</b>, lalu isi hasilnya di sini.</p>
      <div className={"grid gap-4 "+(l.qty>1?"lg:grid-cols-2":"")}>{Array.from({length:l.qty},(_,i)=><Field key={i} label={l.qty>1?"Isi unit "+(i+1):"Isi produk"} hint={l.activationEmails[i]?"Aktivasi untuk "+l.activationEmails[i]+". Tulis konfirmasi undangannya.":"Kode, akun atau tautan. Pembeli melihatnya persis seperti ini."}>
        <textarea name={"unit-"+i} className={area+" min-h-28 resize-y font-mono text-xs"} required maxLength={8000} autoComplete="off" spellCheck={false}/></Field>)}</div>
      <Attach files={files} change={setFiles}/>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={"Total dibayar ke supplier ("+l.currency+")"} hint={`Untuk ${l.qty} unit. Sudah terisi harga saat dipesan, ubah kalau yang kamu bayar berbeda.`}>
          <input name="cost" className={input} inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" title="Contoh 0,17 atau 0.17" required value={cost} onChange={e=>setCost(e.target.value)}/></Field>
        <Field label="ID order supplier" hint="Boleh kosong"><input name="external" className={input} maxLength={200}/></Field></div>
      <dl aria-live="polite" className="grid gap-x-6 rounded-lg bg-(--muted) px-3 py-1 sm:grid-cols-3">
        <Fact label="Kurs saat dipesan">1 {l.currency} = {rupiah(l.rate)}</Fact>
        <Fact label="Modal dalam rupiah">{paid?"± "+currency(String(idr)):"—"}</Fact>
        <Fact label={profit<0?"Perkiraan rugi":"Perkiraan laba"}><span className={paid && profit<0?"text-rose-700":""}>{paid?"± "+currency(String(Math.abs(profit))):"—"}</span></Fact></dl>
      {paid>0 && odd && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900">Harga saat dipesan {compact(expected.toFixed(10))} {l.currency}. Isianmu {compact(paid.toFixed(10))} {l.currency}. Periksa lagi sebelum mengirim karena angka ini masuk pembukuan.</p>}</>}
    <div className="grid gap-3 sm:flex sm:flex-row-reverse sm:items-end sm:justify-between"><Submit save={save}>{closing?"Hentikan pengiriman":"Kirim ke pembeli"}</Submit>
      <button type="button" className={link+" min-h-9 text-center"} onClick={()=>close(!closing)}>{closing?"Kembali ke pengiriman":"Tidak bisa dikirim"}</button></div>
  </form>;
}

const rupiah = (rate: string) => "Rp"+Number(rate).toLocaleString("id-ID",{maximumFractionDigits:2});
function Fact({label,children}:{label:string;children:ReactNode}) {
  return <div className="min-w-0 py-2"><dt className={muted}>{label}</dt><dd className="font-medium wrap-anywhere tabular-nums">{children}</dd></div>;
}

const parts: Record<string,string> = { deliveredKey:"Isi yang dikirim", activationEmail:"Email aktivasi", activationInstructions:"Petunjuk aktivasi", activationEta:"Perkiraan aktivasi" };
/** Isi yang ditulis admin sendiri langsung dibuka. Isi dari supplier meminta alasan. Keduanya tercatat di audit. */
function Reveal({id,unit,manual}:{id:number;unit:number;manual:boolean}) {
  const [asking,ask] = useState(false);
  const [busy,wait] = useState(false);
  const [secret,show] = useState<Record<string,unknown>|null>(null);
  const [error,fail] = useState("");
  async function open(reason: string) {
    fail(""); wait(true);
    try { show(await request("deliveries/"+id+"/reveal",{reason})); ask(false); } catch (err) { fail((err as Error).message); } finally { wait(false); }
  }
  // Isi rahasia hanya hidup di state komponen, tidak masuk cache query.
  if (secret) return <div className="w-full rounded-lg bg-(--muted) p-3"><dl className="grid gap-2">{Object.entries(secret).filter(([,v])=>v!=null && !(Array.isArray(v) && !v.length)).map(([k,v])=><div key={k}><dt className={muted}>{parts[k] ?? k}</dt>
    <dd className="mt-1 font-mono text-xs wrap-anywhere whitespace-pre-wrap">{typeof v==="string"?v:JSON.stringify(v,null,2)}</dd></div>)}</dl><Button className="mt-3" size="sm" variant="outline" onClick={()=>show(null)}>Sembunyikan</Button></div>;
  if (!asking) return <><Button size="sm" variant="outline" disabled={busy} onClick={()=>manual?void open("Melihat lagi isi kiriman manual"):ask(true)} aria-label={(manual?"Lihat isi terkirim unit ":"Buka isi unit ")+unit}><Eye/>{busy?"Membuka…":manual?"Lihat isi terkirim":"Buka isi"}</Button>
    {error && <p role="alert" className="w-full text-rose-700">{error}</p>}</>;
  return <form className="flex w-full flex-wrap gap-2" onSubmit={e=>{ e.preventDefault(); void open(values(e.currentTarget).reason); }}>
    <input name="reason" aria-label="Alasan membuka isi" placeholder="Alasan, tercatat di audit" className={input+" flex-1"} required minLength={5} maxLength={300}/><Button type="submit" size="sm" className="h-9" disabled={busy}>Buka</Button>
    {error && <p role="alert" className="w-full text-rose-700">{error}</p>}</form>;
}

function LineCard({l,order}:{l:Line;order:AdminOrder["order"]}) {
  const s = l.snapshot as {netMargin?:string|null}|null;
  const get = useMutation({ mutationFn:(f: Line["files"][number])=>download("delivery-files/"+f.id,f.name), onError:err=>toast.error(err.message) });
  return <section className={box}>
    <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="min-w-0 font-semibold wrap-anywhere">{l.name} × {l.qty}</h3><Badge status={l.status}/></div>
    <dl className="mt-2 grid grid-cols-2 gap-x-6 sm:grid-cols-3 lg:grid-cols-4">
      <Fact label="Supplier">{l.provider}</Fact>
      <Fact label="Harga supplier saat dipesan">{compact(l.unitCost)} {l.currency} per unit</Fact>
      <Fact label="Kurs saat dipesan">1 {l.currency} = {rupiah(l.rate)}</Fact>
      {l.actual?<Fact label="Modal aktual">{currency(l.actual)}{l.charged && <span className={muted+" block font-normal"}>Dibayar {compact(l.charged)} {l.currency}</span>}</Fact>:<Fact label="Estimasi modal">{currency(l.estimated)}</Fact>}
      {s?.netMargin && <Fact label="Margin">{percent(s.netMargin)}</Fact>}
      <Fact label="SKU">{l.sku}</Fact>
      <Fact label="ID order supplier">{l.reference ?? "Tidak diisi"}</Fact>
      {l.purchaseStartedAt && <Fact label="Dibeli">{when(l.purchaseStartedAt,true)}</Fact>}
      {l.attempts>0 && <Fact label="Percobaan">{l.attempts}</Fact>}</dl>
    {l.units.length>0 && <ul className="mt-2 grid gap-3 border-t border-(--border) pt-3">{l.units.map(u=><li key={u.id} className="flex flex-wrap items-center gap-2"><span>Unit {u.unit}</span><Badge status={u.status}/>{u.deliveredAt && <span className={muted+" mr-auto"}>{when(u.deliveredAt,true)}</span>}
      {l.canReveal && u.status==="DELIVERED" && <Reveal id={u.id} unit={u.unit} manual={l.manual}/>}</li>)}</ul>}
    {l.files.length>0 && <div className="mt-3 border-t border-(--border) pt-3"><h4 className="mb-2 font-medium">Lampiran terkirim</h4><ul className="grid gap-2 sm:grid-cols-2">{l.files.map(f=><li key={f.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-(--border) py-1 pr-1 pl-2.5">
      <Paperclip className="size-3.5 shrink-0"/><span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span><span className={muted+" shrink-0"}>{fileSize(f.size)}</span>
      {l.canReveal && <Button size="icon-sm" variant="ghost" disabled={get.isPending} aria-label={"Unduh "+f.name} onClick={()=>get.mutate(f)}><Download/></Button>}</li>)}</ul></div>}
    {l.reason && l.reason!=="MANUAL_FULFILLMENT" && <p className="mt-2 text-amber-900">Kode galat supplier: {l.reason}</p>}
    {order.origin==="LIVE" ? order.status==="MANUAL_REVIEW" && ["REVIEW","WAITING"].includes(l.status) && <Fulfill l={l}/> : l.status==="REVIEW" && <Resolve l={l}/>}
  </section>;
}

export function OrderDetail({id,close}:{id:number;close:()=>void}) {
  const {data:d,error} = useAdmin<AdminOrder>("orders/"+id);
  return <Modal title="Detail pesanan" close={close} wide>
    {!d?<State error={error}/>:<div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 wrap-anywhere"><p className="font-mono text-xs">{d.order.invoice}</p><p className="font-medium">{d.order.email}</p><p className={muted}>{d.order.origin} · Korelasi {d.order.correlationId ?? "—"}</p></div>
        <div className="flex flex-wrap gap-2"><Badge status={d.order.status}/>{labels[d.order.payment]!==labels[d.order.status] && <Badge status={d.order.payment}/>}</div></div>
      {d.lines.map(l=><LineCard key={l.id} l={l} order={d.order}/>)}
      <div className="grid items-start gap-4 md:grid-cols-2">
        <div className="grid min-w-0 gap-4">
          {d.attempts.length ? d.attempts.map(p=><Payment key={p.id+":"+p.remaining} p={p} lines={d.lines} fee={d.order.customerFee}/>) : <p className={box+" text-(--muted-foreground)"}>Belum ada pembayaran.</p>}
          {d.credits.map(c=><div key={c.id} className={box+" wrap-anywhere"}>Refund #{c.id} · {currency(c.amount)} <Badge status={c.status}/><p className={muted}>{c.reason}</p></div>)}
          <section className={box}><h3 className="font-semibold">Rincian tagihan</h3><Row label="Subtotal" value={currency(d.order.subtotal)}/><Row label="Diskon" value={currency(d.order.discount)}/><Row label="Biaya pelanggan" value={currency(d.order.customerFee)}/>
            <Row label="Tagihan" value={currency(d.order.total)} bold/><Row label="Biaya merchant" value={currency(d.order.merchantFee)}/></section>
        </div>
        <section className={box}><h3 className="mb-3 font-semibold">Riwayat</h3>
          <ol className="grid gap-3">{d.history.map((h,i)=><li key={i} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-(--border) pb-3 last:border-0 last:pb-0"><Badge status={h.status}/><span className={muted}>{when(h.at,true)}{h.actor && h.actor!=="system" ? " · manual" : ""}</span>{h.note && <span className={muted+" w-full wrap-anywhere"}>{h.note}</span>}</li>)}</ol></section>
      </div>
    </div>}
  </Modal>;
}

const states = [["WAITING_PAYMENT","Menunggu bayar"],["PROCESSING","Diproses"],["PARTIALLY_COMPLETED","Sebagian selesai"],["MANUAL_REVIEW","Perlu tinjauan"],["COMPLETED","Selesai"],["REFUNDED","Refund"],["FAILED","Gagal"],["CANCELLED","Dibatalkan"],["EXPIRED","Kedaluwarsa"]] as const;
export function Orders() {
  const url = useUrl();
  const offset = url.number("offset"), id = url.number("id");
  const {data,error} = useAdmin<AdminOrders>("orders"+query({q:url.get("q"),status:url.get("status"),offset}));
  return <Section title="Pesanan" note="Klik invoice untuk detail, tinjauan dan refund">
    <Bar><Search placeholder="Invoice atau email"/><Filter name="status" label="Semua status" options={states}/></Bar>
    {!data?<State error={error}/>:<>
      <Table label="Daftar pesanan" head={["Invoice","Produk","Supplier","Pembayaran","Pesanan","Total"]} empty="Tidak ada pesanan yang cocok.">{data.rows.map(row=><tr key={row.id}>
        <td><button className={link+" font-mono text-xs"} title={row.invoice} onClick={()=>url.set({id:row.id})}>{row.invoice.length>18?row.invoice.slice(0,18)+"…":row.invoice}</button><p className={muted}>{row.email}</p></td>
        <td><p className="max-w-52 truncate" title={row.products}>{row.products}</p><p className={muted}>{when(row.at,true)}</p></td><td><p className="max-w-40 truncate" title={row.suppliers ?? undefined}>{row.suppliers ?? "—"}</p></td>
        <td><Badge status={row.doublePaid?"DUPLICATE_PAYMENT":row.payment}/></td><td><Badge status={row.status}/></td><td className="font-medium">{currency(row.total)}</td></tr>)}</Table>
      <PageButtons offset={offset} step={15} more={data.more} go={n=>url.set({offset:n})}/></>}
    {id>0 && <OrderDetail key={id} id={id} close={()=>url.set({id:""})}/>}
  </Section>;
}
