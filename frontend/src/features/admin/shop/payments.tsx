import { useState } from "react";
import type { AdminMethods, AdminOrder } from "@porto/api";
import { Pencil, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Bar, box, Check, currency, Field, Filter, input, labels, link, Modal, muted, PageButtons, percent, query, Row, Search, Section, State, Submit, Table, useAdmin, useCan, useSave, useUrl, values, Views, when } from "./common";
import { OrderDetail } from "./orders";

type PaymentRow = { id:number; orderId:number; invoice:string; email:string; method:string|null; gateway:string|null; status:string; reference:string|null; externalId:string|null; amount:string; total:string|null;
  customerFee:string; merchantFee:string; net:string|null; accepted:boolean; reviewReason:string|null; createdAt:string; paidAt:string|null; expiredAt:string|null; settlement:string };
type RefundRow = { id:number; paymentId:number; orderId:number; invoice:string; amount:string; reason:string; status:AdminOrder["credits"][number]["status"]; reviewReason:string|null; attempts:number; requestedAt:string; decidedAt:string|null;
  decisionNote:string|null; completedAt:string|null; externalRefundId:string|null };
type Webhook = { id:number; paymentId:number|null; eventType:string; signatureValid:boolean; processingStatus:string; processingAttempts:number; errorMessage:string|null; receivedAt:string; processedAt:string|null };
const choices = (keys: string[]) => keys.map(k=>[k,labels[k]] as const);

function PaymentDetail({id,close,openOrder}:{id:number;close:()=>void;openOrder:(id:number)=>void}) {
  const {data:d,error} = useAdmin<{payment:PaymentRow;history:{id:number;previousStatus:string|null;currentStatus:string;source:string;description:string|null;createdAt:string}[]}>("payments/"+id);
  const check = useSave(undefined,"Status gateway diperiksa");
  return <Modal title={"Pembayaran #"+id} close={close}>{!d?<State error={error}/>:<div className="grid gap-4">
    <div className="flex flex-wrap gap-2"><Badge status={d.payment.status}/><Badge status={d.payment.settlement}/>{d.payment.reviewReason && <Badge status={d.payment.reviewReason}/>}</div>
    <div><Row label="Invoice" value={<button className={link} onClick={()=>openOrder(d.payment.orderId)}>{d.payment.invoice}</button>}/><Row label="Metode" value={`${d.payment.method ?? "—"} · ${d.payment.gateway ?? "—"}`}/>
      <Row label="Referensi toko" value={d.payment.reference ?? "—"}/><Row label="Referensi gateway" value={d.payment.externalId ?? "—"}/><Row label="Nilai pesanan" value={currency(d.payment.amount)}/>
      <Row label="Biaya pelanggan" value={currency(d.payment.customerFee)}/><Row label="Total dibayar" value={currency(d.payment.total)} bold/><Row label="Biaya merchant" value={currency(d.payment.merchantFee)}/><Row label="Neto diterima" value={currency(d.payment.net)}/>
      <Row label="Dibayar" value={d.payment.paidAt?when(d.payment.paidAt,true):"Belum"}/>{d.payment.expiredAt && <Row label="Batas bayar" value={when(d.payment.expiredAt,true)}/>}</div>
    <Button variant="outline" disabled={check.isPending} onClick={()=>check.mutate({path:"payments/"+id+"/reconcile",body:{}})}><RefreshCw/>{check.isPending?"Memeriksa…":"Cek ulang ke gateway"}</Button>
    <h3 className="font-semibold">Riwayat status</h3>
    <ol className="grid gap-2">{d.history.map(h=><li key={h.id} className="flex flex-wrap justify-between gap-2"><span><Badge status={h.currentStatus}/> <span className={muted}>{h.source}{h.description && " · "+h.description}</span></span><span className={muted}>{when(h.createdAt,true)}</span></li>)}</ol>
  </div>}</Modal>;
}
function Transactions() {
  const url = useUrl();
  const offset = url.number("offset"), id = url.number("id"), order = url.number("order");
  const {data,error} = useAdmin<{rows:PaymentRow[];more:boolean}>("payments"+query({q:url.get("q"),status:url.get("status"),settlement:url.get("settlement"),limit:25,offset}));
  return <Section title="Transaksi pembayaran" note="Semua percobaan bayar, termasuk yang gagal">
    <Bar><Search placeholder="Invoice, email atau referensi"/><Filter name="status" label="Semua status" options={choices(["CREATED","PENDING","PAID","FAILED","EXPIRED","CANCELLED","PARTIALLY_REFUNDED","REFUNDED"])}/>
      <Filter name="settlement" label="Semua settlement" options={choices(["NONE","PENDING","PARTIALLY_SETTLED","SETTLED","RECONCILED","DISPUTED"])}/></Bar>
    {!data?<State error={error}/>:<><Table label="Daftar pembayaran" head={["Invoice","Metode","Status","Settlement","Total","Biaya merchant"]} empty="Tidak ada pembayaran yang cocok.">{data.rows.map(p=><tr key={p.id}>
      <td><button className={link+" font-mono text-xs"} onClick={()=>url.set({id:p.id})}>{p.invoice.length>18?p.invoice.slice(0,18)+"…":p.invoice}</button><p className={muted}>{p.email}</p></td>
      <td>{p.method ?? "—"}<p className={muted}>{when(p.createdAt,true)}</p></td><td><Badge status={p.reviewReason ?? p.status}/></td><td><Badge status={p.settlement}/></td><td>{currency(p.total ?? p.amount)}</td><td>{currency(p.merchantFee)}</td></tr>)}</Table>
      <PageButtons offset={offset} more={data.more} go={n=>url.set({offset:n})}/></>}
    {order>0 ? <OrderDetail id={order} close={()=>url.set({order:""})}/> : id>0 && <PaymentDetail key={id} id={id} close={()=>url.set({id:""})} openOrder={n=>url.set({order:n})}/>}
  </Section>;
}

function RefundAction({r,close}:{r:RefundRow;close:()=>void}) {
  const waiting = r.status==="REQUESTED";
  const [choice,choose] = useState(waiting?"approve":"retry");
  const save = useSave(close,"Refund diperbarui");
  return <Modal title={"Refund #"+r.id} close={close}><Row label="Invoice" value={r.invoice}/><Row label="Nominal" value={currency(r.amount)} bold/><Row label="Alasan" value={r.reason}/>{r.reviewReason && <Row label="Ditahan karena" value={r.reviewReason}/>}
    <form className="mt-3 grid gap-4" onSubmit={e=>{ e.preventDefault(); const note = values(e.currentTarget).note;
      save.mutate(waiting?{path:`refunds/${r.id}/decision`,body:{approve:choice==="approve",note}}:{path:`refunds/${r.id}/recheck`,body:{failIfMissing:choice==="fail",note}}); }}>
      <fieldset className="grid"><legend className="font-medium">Keputusan</legend>{(waiting?[["approve","Setujui dan kirim ke gateway"],["reject","Tolak"]]:[["retry","Cek gateway, kirim ulang bila belum ada"],["fail","Cek gateway, tandai gagal bila belum ada"]]).map(([v,t])=>
        <label key={v} className="flex min-h-9 items-center gap-2"><input type="radio" name="choice" value={v} checked={choice===v} onChange={()=>choose(v)} className="size-4 accent-(--primary)"/>{t}</label>)}</fieldset>
      <Field label="Catatan"><input name="note" className={input} required minLength={3} maxLength={300}/></Field><Submit save={save}>Simpan keputusan</Submit></form></Modal>;
}
export function Refunds() {
  const url = useUrl(), can = useCan();
  const offset = url.number("offset"), order = url.number("order");
  const {data,error} = useAdmin<{rows:RefundRow[];more:boolean}>("refunds"+query({limit:25,offset}));
  const [edit,set] = useState<RefundRow>();
  return <Section title="Refund" note="Diajukan dari detail pesanan, disetujui di sini, lalu dikirim oleh worker">
    {!data?<State error={error}/>:<><Table label="Daftar refund" head={["Refund","Alasan","Status","Nominal","Diajukan",""]} empty="Belum ada refund.">{data.rows.map(r=><tr key={r.id}>
      <td><button className={link} onClick={()=>url.set({order:r.orderId})}>#{r.id}</button><p className={muted+" font-mono"}>{r.invoice.slice(0,18)}</p></td><td><p className="max-w-56 truncate" title={r.reason}>{r.reason}</p>{r.decisionNote && <p className={muted}>{r.decisionNote}</p>}</td>
      <td><Badge status={r.reviewReason && r.status==="PROCESSING"?"MANUAL_REVIEW":r.status}/></td><td>{currency(r.amount)}</td><td>{when(r.requestedAt,true)}</td>
      <td>{can("shop.refund.approve") && (r.status==="REQUESTED" || (r.status==="PROCESSING" && r.reviewReason)) && <Button size="sm" variant="outline" onClick={()=>set(r)}>{r.status==="REQUESTED"?"Putuskan":"Periksa"}</Button>}</td></tr>)}</Table>
      <PageButtons offset={offset} more={data.more} go={n=>url.set({offset:n})}/></>}
    {edit && <RefundAction r={edit} close={()=>set(undefined)}/>}{order>0 && <OrderDetail id={order} close={()=>url.set({order:""})}/>}
  </Section>;
}

function Method({item,close}:{item:AdminMethods[number];close:()=>void}) {
  const save = useSave(close);
  return <Modal title={item.name} close={close}><form className="grid gap-4" onSubmit={e=>{
    e.preventDefault();
    const data = values(e.currentTarget);
    save.mutate({path:"payment-methods/"+item.id,method:"PATCH",body:{...data,isActive:"isActive" in data,expirationMinutes:Number(data.expirationMinutes),sortOrder:Number(data.sortOrder)}});
  }}>
    <Field label="Skema biaya"><select className={input} name="feeType" defaultValue={item.feeType}><option value="FIXED">Tetap</option><option value="PERCENTAGE">Persentase</option><option value="FIXED_AND_PERCENTAGE">Kombinasi</option></select></Field>
    <Field label="Penanggung"><select className={input} name="feeBearer" defaultValue={item.feeBearer}><option value="CUSTOMER">Pelanggan</option><option value="MERCHANT">Penjual</option><option value="SHARED">Berbagi</option></select></Field>
    <div className="grid grid-cols-2 gap-3">{([["feeFlat","Biaya tetap"],["feePercentage","Persentase"],["minimumAmount","Minimum"],["maximumAmount","Maksimum"],["expirationMinutes","Durasi (menit)"],["sortOrder","Urutan"]] as const).map(([key,title])=>
      <Field key={key} label={title}><input className={input} name={key} inputMode="decimal" required defaultValue={item[key]}/></Field>)}</div>
    <Check name="isActive" defaultChecked={item.isActive} label="Metode aktif"/><Submit save={save}>Simpan metode</Submit>
  </form></Modal>;
}
export function Methods() {
  const {data,error} = useAdmin<AdminMethods>("payment-methods?limit=100");
  const [edit,set] = useState<AdminMethods[number]>();
  if (!data) return <State error={error}/>;
  return <><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{data.map(m=><button key={m.id} onClick={()=>set(m)} className={box+" cursor-pointer text-left hover:border-(--primary)"}>
    <span className="mb-2 flex items-center justify-between font-semibold">{m.name}<Pencil className="size-4"/></span><span className="block">{m.isActive?"Aktif":"Nonaktif"} · {m.expirationMinutes} menit</span>
    <span className={muted}>{[m.feeType!=="PERCENTAGE" && currency(m.feeFlat),m.feeType!=="FIXED" && percent(m.feePercentage)].filter(Boolean).join(" + ")} · {{CUSTOMER:"ditanggung pelanggan",MERCHANT:"ditanggung penjual",SHARED:"dibagi"}[m.feeBearer]}</span></button>)}</div>
    {!data.length && <p className={muted}>Belum ada metode pembayaran.</p>}{edit && <Method item={edit} close={()=>set(undefined)}/>}</>;
}
function Webhooks() {
  const url = useUrl();
  const offset = url.number("offset");
  const {data,error} = useAdmin<Webhook[]>("payment-webhooks"+query({limit:25,offset}));
  return <Section title="Webhook" note="Isi sensitif sudah dibuang sebelum disimpan">{!data?<State error={error}/>:<><Table label="Daftar webhook" head={["Diterima","Jenis","Tanda tangan","Status","Percobaan","Galat"]} empty="Belum ada webhook.">{data.map(w=><tr key={w.id}>
    <td>{when(w.receivedAt,true)}</td><td>{w.eventType}{w.paymentId && <p className={muted}>Pembayaran #{w.paymentId}</p>}</td><td>{w.signatureValid?"Sah":"Tidak sah"}</td><td><Badge status={w.processingStatus}/></td><td>{w.processingAttempts}</td><td>{w.errorMessage ?? "—"}</td></tr>)}</Table>
    <PageButtons offset={offset} more={data.length===25} go={n=>url.set({offset:n})}/></>}</Section>;
}
export function Payments() {
  const view = useUrl().get("view"), can = useCan();
  return <><Views options={[["","Transaksi"],["refund","Refund"],...(can("shop.settings.manage")?[["metode","Metode"]] as const:[]),["webhook","Webhook"]]}/>
    {view==="refund"?<Refunds/>:view==="metode"?<Methods/>:view==="webhook"?<Webhooks/>:<Transactions/>}</>;
}
