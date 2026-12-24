import { useState } from "react";
import type { AdminOrder, AdminOrders } from "@porto/api";
import { Eye, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Bar, box, Check, compact, currency, Field, Filter, input, link, Modal, muted, PageButtons, percent, query, request, Row, Search, Section, State, Submit, Table, useAdmin, useCan, useKey, useSave, useUrl, values, when } from "./common";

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

/** Pesanan asli. Admin membeli sendiri di supplier, lalu mengisi hasilnya per unit. */
function Fulfill({l}:{l:Line}) {
  const [closing,close] = useState(false);
  const save = useSave(undefined,closing?"Pengiriman dihentikan":"Produk terkirim ke pembeli");
  return <form className="mt-3 grid gap-3 rounded-lg bg-(--muted) p-3" onSubmit={e=>{
    e.preventDefault();
    const data = values(e.currentTarget);
    save.mutate({path:"order-items/"+l.id+"/resolve",body:closing?{action:"CLOSE",reason:data.reason}
      :{action:"DELIVER",keys:Array.from({length:l.qty},(_,i)=>data["unit-"+i]),cost:data.cost,...(data.external && {externalOrderId:data.external})}});
  }}>
    {closing?<><p>Produk tidak akan dikirim. Kembalikan dana pembeli sendiri lewat transfer.</p>
      <Field label="Alasan"><input name="reason" className={input} required minLength={5} maxLength={300}/></Field></>
    :<><p className="wrap-anywhere">Beli {l.qty} unit di {l.provider} dengan ID produk <b className="font-mono">{l.product}</b>, lalu isi hasilnya di sini.</p>
      {Array.from({length:l.qty},(_,i)=><Field key={i} label={l.qty>1?"Isi unit "+(i+1):"Isi produk"} hint={l.activationEmails[i]?"Aktivasi untuk "+l.activationEmails[i]+". Tulis konfirmasi undangannya.":"Kode, akun atau tautan. Pembeli melihatnya persis seperti ini."}>
        <textarea name={"unit-"+i} className={input+" h-auto min-h-20 py-2 font-mono text-xs"} required maxLength={8000} autoComplete="off" spellCheck={false}/></Field>)}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={"Total dibayar ke supplier ("+l.currency+")"} hint={"Harga saat dipesan "+compact(l.unitCost)+" per unit"}><input name="cost" className={input} inputMode="decimal" pattern="[0-9]+([.][0-9]+)?" required/></Field>
        <Field label="ID order supplier" hint="Boleh kosong"><input name="external" className={input} maxLength={200}/></Field></div></>}
    <Submit save={save}>{closing?"Hentikan pengiriman":"Kirim ke pembeli"}</Submit>
    <button type="button" className={link} onClick={()=>close(!closing)}>{closing?"Kembali ke pengiriman":"Tidak bisa dikirim"}</button>
  </form>;
}

function Reveal({id,unit}:{id:number;unit:number}) {
  const [asking,ask] = useState(false);
  const [secret,show] = useState<Record<string,unknown>|null>(null);
  const [error,fail] = useState("");
  // Isi rahasia hanya hidup di state komponen, tidak masuk cache query.
  if (secret) return <div className="mt-2 w-full rounded-lg border border-(--border) p-3"><dl className="grid gap-1">{Object.entries(secret).filter(([,v])=>v!=null).map(([k,v])=><div key={k}><dt className={muted}>{k}</dt>
    <dd className="font-mono text-xs wrap-anywhere whitespace-pre-wrap">{typeof v==="string"?v:JSON.stringify(v,null,2)}</dd></div>)}</dl><Button className="mt-2" size="sm" variant="outline" onClick={()=>show(null)}>Sembunyikan</Button></div>;
  if (!asking) return <Button size="xs" variant="ghost" onClick={()=>ask(true)} aria-label={"Buka isi unit "+unit}><Eye/>Buka isi</Button>;
  return <form className="mt-2 flex w-full flex-wrap gap-2" onSubmit={async e=>{ e.preventDefault(); fail("");
    try { show(await request("deliveries/"+id+"/reveal",values(e.currentTarget))); ask(false); } catch (err) { fail((err as Error).message); } }}>
    <input name="reason" aria-label="Alasan membuka isi" placeholder="Alasan, tercatat di audit" className={input+" flex-1"} required minLength={5} maxLength={300}/><Button type="submit" size="sm">Buka</Button>
    {error && <p role="alert" className="w-full text-rose-700">{error}</p>}</form>;
}

export function OrderDetail({id,close}:{id:number;close:()=>void}) {
  const {data:d,error} = useAdmin<AdminOrder>("orders/"+id);
  const can = useCan();
  return <Modal title="Detail pesanan" close={close} wide>
    {!d?<State error={error}/>:<div className="grid items-start gap-5 md:grid-cols-2">
      <div className="grid min-w-0 gap-4">
        <div className="wrap-anywhere"><p className="font-mono text-xs">{d.order.invoice}</p><p>{d.order.email}</p><p className={muted}>{d.order.origin} · Korelasi {d.order.correlationId ?? "—"}</p></div>
        <div className="flex flex-wrap gap-2"><Badge status={d.order.status}/><Badge status={d.order.payment}/></div>
        {d.lines.map(l=>{ const s = l.snapshot as {netMargin?:string|null;rate?:string}|null; return <div key={l.id} className="border-t border-(--border) pt-3">
          <div className="flex flex-wrap justify-between gap-2"><b>{l.name} × {l.qty}</b><Badge status={l.status}/></div>
          <p className={muted+" mt-1 wrap-anywhere"}>{l.provider} · {l.sku} · {l.actual?"Modal aktual":"Estimasi modal"} {currency(l.actual??l.estimated)}{s?.rate && <> · Kurs {compact(s.rate)}</>}{s?.netMargin && <> · Margin {percent(s.netMargin)}</>}</p>
          <p className={muted+" wrap-anywhere"}>Order supplier {l.reference ?? "belum ada"}{l.purchaseStartedAt && <> · Dibeli {when(l.purchaseStartedAt,true)}</>} · {l.attempts} percobaan</p>
          {l.units.length>0 && <ul className="mt-2 grid gap-1">{l.units.map(u=><li key={u.id} className="flex flex-wrap items-center gap-2"><span>Unit {u.unit}</span><Badge status={u.status}/>{u.deliveredAt && <span className={muted}>{when(u.deliveredAt,true)}</span>}
            {can("shop.delivery.reveal") && u.status==="DELIVERED" && <Reveal id={u.id} unit={u.unit}/>}</li>)}</ul>}
          {l.reason && l.reason!=="MANUAL_FULFILLMENT" && <p className="mt-2 text-amber-900">Kode galat supplier: {l.reason}</p>}
          {d.order.origin==="LIVE" ? d.order.status==="MANUAL_REVIEW" && ["REVIEW","WAITING"].includes(l.status) && <Fulfill l={l}/> : l.status==="REVIEW" && <Resolve l={l}/>}
        </div>; })}
        <div><Row label="Subtotal" value={currency(d.order.subtotal)}/><Row label="Diskon" value={currency(d.order.discount)}/><Row label="Biaya pelanggan" value={currency(d.order.customerFee)}/>
          <Row label="Tagihan" value={currency(d.order.total)} bold/><Row label="Biaya merchant" value={currency(d.order.merchantFee)}/></div>
      </div>
      <div className="grid min-w-0 gap-4">
        <h3 className="font-semibold">Pembayaran</h3>
        {d.attempts.length ? d.attempts.map(p=><Payment key={p.id+":"+p.remaining} p={p} lines={d.lines} fee={d.order.customerFee}/>) : <p className={muted}>Belum ada pembayaran.</p>}
        {d.credits.map(c=><div key={c.id} className="wrap-anywhere">Refund #{c.id} · {currency(c.amount)} <Badge status={c.status}/><p className={muted}>{c.reason}</p></div>)}
        <h3 className="font-semibold">Riwayat</h3>
        <ol className="grid gap-2">{d.history.map((h,i)=><li key={i} className="flex flex-wrap justify-between gap-2 border-b border-(--border) pb-2"><span><Badge status={h.status}/>{h.note && <span className={muted+" mt-1 block"}>{h.note}</span>}</span><span className={muted}>{when(h.at,true)}{h.actor && h.actor!=="system" ? " · manual" : ""}</span></li>)}</ol>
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
      <Table label="Daftar pesanan" head={["Invoice","Produk","Pembayaran","Pesanan","Total"]} empty="Tidak ada pesanan yang cocok.">{data.rows.map(row=><tr key={row.id}>
        <td><button className={link+" font-mono text-xs"} title={row.invoice} onClick={()=>url.set({id:row.id})}>{row.invoice.length>18?row.invoice.slice(0,18)+"…":row.invoice}</button><p className={muted}>{row.email}</p></td>
        <td><p className="max-w-52 truncate" title={row.products}>{row.products}</p><p className={muted}>{when(row.at,true)}</p></td>
        <td><Badge status={row.doublePaid?"DUPLICATE_PAYMENT":row.payment}/></td><td><Badge status={row.status}/></td><td className="font-medium">{currency(row.total)}</td></tr>)}</Table>
      <PageButtons offset={offset} step={15} more={data.more} go={n=>url.set({offset:n})}/></>}
    {id>0 && <OrderDetail key={id} id={id} close={()=>url.set({id:""})}/>}
  </Section>;
}
