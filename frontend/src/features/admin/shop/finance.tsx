import { useState } from "react";
import type { ShopAdminData } from "@porto/api";
import { Download, Plus, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BACKEND_URL } from "@/lib/backend-url";
import { Badge, compact, currency, Field, filled, Filter, input, link, Modal, muted, PageButtons, percent, query, Row, Section, State, Submit, Table, today, useAdmin, useCan, useKey, useSave, useUrl, values, Views, when, type Report } from "./common";
import { pointLabel, RangeBar, useRange } from "./dashboard";
import { TimeChart } from "./charts";

type Entry = Report["adjustments"][number];
type Mode = "EXPENSE"|"TOPUP"|"SUPPLIER_REFUND"|"ADJUSTMENT_IN";
export const categories = ["Domain","Hosting","Server","Pemasaran","Langganan","Operasional","Transaksi","Lainnya"];
const kinds: Record<string,string> = {EXPENSE:"Pengeluaran",TOPUP:"Top up supplier",SUPPLIER_REFUND:"Refund dari supplier",ADJUSTMENT_IN:"Koreksi saldo masuk",ADJUSTMENT_OUT:"Koreksi saldo keluar"};
const accounts = [["1100","Bank dan kas"],["1200","Piutang gateway"],["1300","Saldo supplier"],["1310","Pembelian dalam proses"],["2100","Kewajiban pelanggan"],["2150","Titipan biaya pelanggan"],["2200","Utang refund"],["3100","Penyesuaian saldo"],["4100","Penjualan"],["4150","Diskon penjualan"],["4200","Retur penjualan"],["5100","HPP"],["6100","Beban gateway"],["6200","Beban operasional"],["7100","Selisih saldo supplier"],["7200","Selisih settlement"]] as const;
const minus = (n: string) => currency((-BigInt(n)).toString());
const digits = "[1-9][0-9]*", decimals = "[0-9]+([.][0-9]+)?";

function useReport() {
  const range = useRange();
  return { ...range, ...useAdmin<Report>(range.valid?`finance?${range.search}&group=${range.group}`:null) };
}
async function download(path: string) {
  const response = await fetch(BACKEND_URL+"/api/admin/shop/"+path,{credentials:"include",cache:"no-store",redirect:"error"});
  if (!response.ok) throw Error("Ekspor gagal. Coba lagi.");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await response.blob());
  a.download = /filename="?([^";]+)/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "laporan-pawa";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function Export({report,pdf=false}:{report:string;pdf?:boolean}) {
  const { search, group, valid } = useRange();
  const [busy,wait] = useState(""), [error,fail] = useState("");
  return <>{["csv","xlsx",...(pdf?["pdf"]:[])].map(format=><Button key={format} size="sm" variant="outline" disabled={!valid || !!busy} onClick={async()=>{ wait(format); fail(""); try { await download(`export?${search}&group=${group}&report=${report}&format=${format}`); } catch (e) { fail((e as Error).message); } finally { wait(""); } }}>
    <Download/>{busy===format?"Menyiapkan…":format==="xlsx"?"Excel":format.toUpperCase()}</Button>)}{error && <p role="alert" className="text-rose-700">{error}</p>}</>;
}

function ProfitLoss() {
  const {data:r,error,valid} = useReport();
  const t = r?.total;
  return <><RangeBar/>{!r || !t ? valid && <State error={error}/> : <div className="grid items-start gap-4 lg:grid-cols-2">
    <Section title="Laba rugi" note="Penjualan diakui per unit saat diserahkan" action={<Export report="profit-loss" pdf/>}><Row label="Penjualan bruto" value={currency(t.grossSales)}/><Row label="Diskon" value={minus(t.discounts)}/><Row label="Retur penjualan" value={minus(t.salesReturns)}/><Row label="Penjualan neto" value={currency(t.sales)} bold/>
      <Row label="HPP" value={minus(t.cost)}/><Row label={"Laba kotor · "+percent(t.grossMargin)} value={currency(t.grossProfit)} bold/><Row label="Beban gateway" value={minus(t.merchantFees)}/><Row label="Beban operasional" value={minus(t.expenses)}/><Row label="Selisih saldo dan settlement" value={minus(t.differences)}/><Row label={"Laba operasi · "+percent(t.operatingMargin)} value={currency(t.profit)} bold/></Section>
    <Section title="Posisi akhir periode" note="Saldo kumulatif, bukan mutasi periode"><Row label="Kas dan bank" value={currency(r.position.cash)}/><Row label="Piutang gateway" value={currency(r.position.receivable)}/><Row label="Saldo supplier" value={currency(r.position.supplierBook)}/><Row label="Pembelian dalam proses" value={currency(r.position.inProcess)}/>
      <Row label="Kewajiban fulfillment" value={currency(r.position.customerLiability)}/><Row label="Utang refund" value={currency(r.position.refundPayable)}/></Section>
    <Section title="Laba per produk" action={<Export report="products"/>}><Table label="Laba per produk" head={["Produk","Unit","Penjualan","HPP","Laba","Refund"]} empty="Belum ada penjualan.">{r.products.map(p=><tr key={p.id}><td>{p.name}<p className={muted}>{p.category}</p></td><td>{p.units}</td><td>{currency(p.sales)}</td><td>{currency(p.cost)}</td><td>{currency(p.profit)}</td><td>{currency(p.refunded)}</td></tr>)}</Table></Section>
    <Section title="Per kategori" action={<Export report="categories"/>}><Table label="Penjualan per kategori" head={["Kategori","Unit","Penjualan","Laba"]} empty="Belum ada penjualan.">{r.categories.map(p=><tr key={p.name}><td>{p.name}</td><td>{p.units}</td><td>{currency(p.sales)}</td><td>{currency(p.profit)}</td></tr>)}</Table></Section>
  </div>}</>;
}
function CashFlow() {
  const {data:r,error,valid,group} = useReport();
  return <><RangeBar/>{!r ? valid && <State error={error}/> : <div className="grid gap-4"><Section title="Arus kas" note="Hanya mutasi rekening. Pembayaran pelanggan masuk kas saat gateway mencairkan." action={<Export report="cash-flow" pdf/>}><Row label="Kas awal" value={currency(r.position.openingCash)}/><Row label="Kas masuk" value={currency(r.total.cashIn)}/><Row label="Kas keluar" value={minus(r.total.cashOut)}/><Row label="Kas akhir" value={currency(r.position.cash)} bold/></Section>
    <TimeChart title="Kas masuk dan keluar" series={["Masuk","Keluar"]} points={r.daily.map(d=>({label:pointLabel(d.date,group),values:[d.cashIn,d.cashOut]}))}/></div>}</>;
}
function Journal() {
  const { search, valid, url } = useRange();
  const offset = url.number("offset"), order = url.number("order");
  const {data,error} = useAdmin<ShopAdminData["journal"]>(valid?`journal?${search}`+query({account:url.get("account"),order,offset}).replace("?","&"):null);
  return <><RangeBar grouped={false}/><Section title="Buku besar" note="Jurnal terposting tidak bisa diubah. Koreksi lewat pembalik." action={<Export report="journal"/>}><div className="mb-4 flex flex-wrap gap-2"><Filter name="account" label="Semua akun" options={accounts.map(([c,n])=>[c,c+" "+n])}/>{order>0 && <Button variant="outline" onClick={()=>url.set({order:"",offset:0})}>Pesanan #{order} ✕</Button>}</div>
    {!data ? valid && <State error={error}/> : <><ul className="grid gap-3">{data.rows.map(j=><li key={j.id} className="rounded-lg border border-(--border) p-3"><div className="flex flex-wrap justify-between gap-2"><b>#{j.id} · {j.memo}</b><span className={muted}>{when(j.at,true)}</span></div>
      <p className={muted+" wrap-anywhere"}>{j.kind} · {j.sourceType} #{j.sourceId}{j.orderId && <> · <button className={link} onClick={()=>url.set({tab:"pesanan",id:j.orderId},{reset:true})}>Pesanan #{j.orderId}</button></>}{j.currency!=="IDR" && <> · {compact(j.original)} {j.currency} × {compact(j.rate)}</>}{j.reversalOf && <> · membalik #{j.reversalOf}</>}{j.correlationId && <> · {j.correlationId}</>}</p>
      <table className="mt-2 w-full tabular-nums"><thead className="sr-only"><tr><th>Akun</th><th>Debit</th><th>Kredit</th></tr></thead><tbody>{j.lines.map((l,i)=><tr key={i} className="border-t border-(--border)"><td className={"py-1.5 "+(l.credit!=="0"?"pl-5":"")}>{l.account} {l.name}</td><td className="text-right">{l.debit==="0"?"":currency(l.debit)}</td><td className="w-28 text-right sm:w-36">{l.credit==="0"?"":currency(l.credit)}</td></tr>)}</tbody></table></li>)}</ul>
      {!data.rows.length && <p className={muted}>Tidak ada jurnal yang cocok.</p>}<PageButtons offset={offset} more={data.more} go={n=>url.set({offset:n})}/></>}</Section></>;
}

function EntryForm({mode,r,close}:{mode:Mode;r:Report;close:()=>void}) {
  const save = useSave(close,"Catatan disimpan"), idempotencyKey = useKey();
  return <Modal title={mode==="ADJUSTMENT_IN"?"Saldo awal supplier":kinds[mode]} close={close}><form className="grid gap-4" onSubmit={e=>{ e.preventDefault(); const d = filled(values(e.currentTarget));
    save.mutate({path:"entries",body:{...d,kind:mode,idempotencyKey,...(mode!=="EXPENSE" && {providerId:Number(d.providerId)}),...(mode==="ADJUSTMENT_IN" && {source:"OPENING"})}}); }}>
    <p className={muted}>Hanya pencatatan. Tidak ada uang yang dipindahkan.</p><Field label="Tanggal (WITA)"><input className={input} type="date" name="date" required defaultValue={today()} max={today()}/></Field>
    {mode==="EXPENSE"?<Field label="Kategori"><select className={input} name="category">{categories.map(v=><option key={v}>{v}</option>)}</select></Field>:<><Field label="Supplier"><select className={input} name="providerId" required>{r.accounts.map(a=><option value={a.id} key={a.id}>{a.name}</option>)}</select></Field>
      <Field label={mode==="SUPPLIER_REFUND"?"USDT yang dikembalikan":"USDT bersih diterima"}><input className={input} name="usdt" inputMode="decimal" required placeholder="100.50" pattern={decimals}/></Field></>}
    <Field label={mode==="TOPUP"?"Total IDR dibayar, termasuk fee":"Nominal IDR"}><input className={input} name="amount" inputMode="numeric" required pattern={digits} placeholder="150000"/></Field>
    {mode==="TOPUP" && <Field label="Fee di dalam total" hint="Rincian saja, tidak ditambahkan lagi"><input className={input} name="fee" inputMode="numeric" pattern="[0-9]*" placeholder="0"/></Field>}
    <Field label="Keterangan"><input name="note" className={input} required minLength={3} maxLength={200}/></Field>
    <div className="grid grid-cols-2 gap-3">{mode!=="ADJUSTMENT_IN" && <Field label="Sumber dana"><input name="source" className={input} maxLength={120}/></Field>}<Field label="Referensi"><input name="reference" className={input} maxLength={120}/></Field></div>
    <Field label="Tautan bukti"><input name="proofUrl" type="url" pattern="https://.*" className={input} placeholder="https://" maxLength={500}/></Field><Submit save={save}>Simpan catatan</Submit></form></Modal>;
}
function Reverse({entry,close}:{entry:Entry;close:()=>void}) {
  const save = useSave(close,"Catatan dibalik"), idempotencyKey = useKey();
  return <Modal title="Balikkan catatan" close={close}><form className="grid gap-4" onSubmit={e=>{ e.preventDefault(); save.mutate({path:`entries/${entry.id}/reverse`,body:{note:values(e.currentTarget).note,idempotencyKey}}); }}><p>Membalik <b>{entry.note}</b> senilai {currency(entry.amount)} dengan tanggal hari ini. Catatan asli tetap ada.</p>
    <Field label="Alasan"><input name="note" className={input} required minLength={3} maxLength={200}/></Field><Submit save={save}>Balikkan</Submit></form></Modal>;
}
function Recurring() {
  const can = useCan();
  const {data,error} = useAdmin<ShopAdminData["recurring"]>("recurring");
  const [adding,add] = useState(false);
  const save = useSave(()=>add(false)), toggle = useSave();
  return <Section title="Beban berulang" note="Diposting otomatis pada tanggal jatuh tempo" action={can("shop.finance.post") && <Button size="sm" variant="outline" onClick={()=>add(true)}><Plus/>Jadwal</Button>}>{!data?<State error={error}/>:<Table label="Beban berulang" head={["Keterangan","Nominal","Berulang","Berikutnya",""]} empty="Belum ada jadwal.">{data.map(r=><tr key={r.id}><td>{r.note}<p className={muted}>{r.category}</p></td><td>{currency(r.amount)}</td>
    <td>{{WEEKLY:"Mingguan",MONTHLY:"Bulanan",YEARLY:"Tahunan"}[r.every]}</td><td>{r.isActive?when(r.nextOn):"Berhenti"}</td><td>{can("shop.finance.post") && <Button size="sm" variant="ghost" disabled={toggle.isPending} onClick={()=>toggle.mutate({path:"recurring/"+r.id,method:"PATCH",body:{isActive:!r.isActive}})}>{r.isActive?"Hentikan":"Lanjutkan"}</Button>}</td></tr>)}</Table>}
    {adding && <Modal title="Jadwal beban" close={()=>add(false)}><form className="grid gap-4" onSubmit={e=>{ e.preventDefault(); save.mutate({path:"recurring",body:filled(values(e.currentTarget))}); }}><Field label="Kategori"><select name="category" className={input}>{categories.map(c=><option key={c}>{c}</option>)}</select></Field><Field label="Nominal IDR"><input name="amount" className={input} inputMode="numeric" required pattern={digits}/></Field>
      <Field label="Keterangan"><input name="note" className={input} required minLength={3} maxLength={200}/></Field><Field label="Berulang"><select name="every" className={input} defaultValue="MONTHLY"><option value="WEEKLY">Mingguan</option><option value="MONTHLY">Bulanan</option><option value="YEARLY">Tahunan</option></select></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Mulai"><input name="startsOn" type="date" className={input} required defaultValue={today()}/></Field><Field label="Berakhir"><input name="endsOn" type="date" className={input}/></Field></div><Submit save={save}>Simpan jadwal</Submit></form></Modal>}</Section>;
}
function Entries() {
  const {data:r,error,valid} = useReport(), can = useCan();
  const [mode,open] = useState<Mode>(), [entry,reverse] = useState<Entry>();
  return <><RangeBar grouped={false}/>{!r ? valid && <State error={error}/> : <div className="grid gap-4"><Section title="Catatan keuangan" note="Beban, top up dan koreksi saldo" action={<><Export report="expenses"/>{can("shop.finance.post") && (["EXPENSE","TOPUP","SUPPLIER_REFUND","ADJUSTMENT_IN"] as const).map((m,i)=><Button key={m} size="sm" variant={i?"outline":"default"} disabled={m!=="EXPENSE" && !r.accounts.length} onClick={()=>open(m)}>{!i && <Plus/>}{m==="ADJUSTMENT_IN"?"Saldo awal":m==="TOPUP"?"Top up":m==="EXPENSE"?"Pengeluaran":"Refund supplier"}</Button>)}</>}>
    <Table label="Catatan keuangan" head={["Tanggal","Keterangan","Jenis","USDT","Nominal",""]} empty="Belum ada catatan pada periode ini.">{r.adjustments.map(e=><tr key={e.id}><td>{when(e.at)}</td><td><p className="max-w-64 truncate" title={e.note}>{e.note}</p>{(e.source || e.reference || e.proofUrl) && <p className={muted}>{[e.source,e.reference].filter(Boolean).join(" · ")}{e.proofUrl && <> <a className="underline" href={e.proofUrl} target="_blank" rel="noopener noreferrer">Bukti</a></>}</p>}</td>
      <td>{kinds[e.kind] ?? e.kind}<p className={muted}>{e.provider ?? e.category}</p></td><td>{e.kind==="EXPENSE"?"—":compact(e.usdt)}</td><td>{currency(e.amount)}{BigInt(e.fee ?? 0)>0 && <p className={muted}>termasuk fee {currency(e.fee)}</p>}</td><td>{e.reversalOf?"Pembalik #"+e.reversalOf:e.reversed?"Sudah dibalik":can("shop.finance.reverse") && <Button variant="ghost" size="sm" onClick={()=>reverse(e)}><Undo2/>Balikkan</Button>}</td></tr>)}</Table></Section><Recurring/></div>}
    {mode && r && <EntryForm mode={mode} r={r} close={()=>open(undefined)}/>}{entry && <Reverse entry={entry} close={()=>reverse(undefined)}/>}</>;
}

function CreateSettlement({close}:{close:()=>void}) {
  const {data,error} = useAdmin<ShopAdminData["unsettled"]>("settlements/unsettled");
  const save = useSave(close,"Batch settlement dibuat");
  const [chosen,choose] = useState<string[]>([]);
  const all: {key:string;id:number;gatewayId:number|null;invoice:string;at:Date|string|null;value:string;method?:string|null}[] = data?[...data.payments.map(p=>({...p,key:"p"+p.id,value:p.net})),...data.refunds.map(p=>({...p,key:"r"+p.id,value:"-"+p.amount}))]:[];
  const picked = all.filter(a=>chosen.includes(a.key)), gateway = picked[0]?.gatewayId;
  return <Modal title="Buat batch settlement" close={close} wide>{!data?<State error={error}/>:<form className="grid gap-4" onSubmit={e=>{ e.preventDefault(); const d = filled(values(e.currentTarget)); save.mutate({path:"settlements",body:{reference:d.reference,dueDate:d.dueDate,note:d.note,gatewayId:gateway,paymentIds:picked.filter(p=>p.key[0]==="p").map(p=>p.id),refundIds:picked.filter(p=>p.key[0]==="r").map(p=>p.id)}}); }}>
    <p>Pilih transaksi yang ada di laporan pencairan gateway. Satu batch untuk satu gateway.</p><div className="max-h-72 overflow-y-auto"><Table label="Transaksi belum dicairkan" head={["","Invoice","Waktu","Neto"]} empty="Semua transaksi sudah masuk batch.">{all.map(a=><tr key={a.key}><td><input type="checkbox" className="size-4 accent-(--primary)" aria-label={"Pilih "+a.invoice} checked={chosen.includes(a.key)} disabled={!!gateway && a.gatewayId!==gateway} onChange={e=>choose(e.target.checked?[...chosen,a.key]:chosen.filter(k=>k!==a.key))}/></td>
      <td className="font-mono text-xs">{a.invoice}<p className={muted}>{a.key[0]==="r"?"Refund":a.method}</p></td><td>{a.at?when(a.at,true):"—"}</td><td>{currency(a.value)}</td></tr>)}</Table></div>
    <Row label={picked.length+" transaksi · seharusnya cair"} value={currency(picked.reduce((n,a)=>n+BigInt(a.value),BigInt(0)).toString())} bold/>
    <div className="grid grid-cols-2 gap-3"><Field label="Referensi gateway"><input name="reference" className={input} required maxLength={120}/></Field><Field label="Jatuh tempo" hint="Kosong mengikuti pengaturan"><input name="dueDate" type="date" className={input}/></Field></div><Field label="Catatan"><input name="note" className={input} maxLength={300}/></Field>
    {save.error && <p role="alert" className="text-rose-700">{save.error.message}</p>}<Button type="submit" disabled={!picked.length || save.isPending}>Buat batch</Button></form>}</Modal>;
}
function SettlementPage({id,close}:{id:number;close:()=>void}) {
  const {data:d,error} = useAdmin<ShopAdminData["settlement"]>("settlements/"+id), can = useCan();
  const receipt = useSave(()=>renew(crypto.randomUUID()),"Mutasi dicatat"), state = useSave(undefined,"Status diperbarui");
  const [key,renew] = useState(()=>crypto.randomUUID()), [kind,choose] = useState("RECEIPT"), [note,write] = useState("");
  const s = d?.settlement;
  const remaining = s?(BigInt(s.expected)-BigInt(s.received)-BigInt(s.adjustment)).toString():"0";
  const act = (action: string) => state.mutate({path:`settlements/${id}/state`,body:{action,note}},{onSuccess:()=>write("")});
  return <Modal title={"Settlement "+(s?.reference ?? "")} close={close} wide>{!d || !s?<State error={error}/>:<div className="grid items-start gap-6 md:grid-cols-2"><div className="grid gap-3"><div><Badge status={s.status}/></div><div><Row label="Seharusnya cair" value={currency(s.expected)}/><Row label="Sudah diterima" value={currency(s.received)}/><Row label="Penyesuaian" value={currency(s.adjustment)}/><Row label="Sisa" value={currency(remaining)} bold/></div>{s.note && <p>{s.note}</p>}
      <Table label="Isi batch" head={["Invoice","Jenis","Neto"]} empty="Kosong.">{d.items.map((i,n)=><tr key={n}><td className="font-mono text-xs">{i.invoice}</td><td>{i.refundId?"Refund":"Pembayaran"}</td><td>{currency(i.amount)}</td></tr>)}</Table></div>
    <div className="grid gap-4"><h3 className="font-semibold">Mutasi</h3><Table label="Mutasi settlement" head={["Tanggal","Jenis","Nominal"]} empty="Belum ada pencairan.">{d.receipts.map(r=><tr key={r.id}><td>{when(r.receivedAt)}<p className={muted}>{r.reference}</p></td><td>{r.kind==="RECEIPT"?"Pencairan":"Penyesuaian"}{r.note && <p className={muted}>{r.note}</p>}</td><td>{currency(r.amount)}</td></tr>)}</Table>
      {can("shop.finance.post") && s.status!=="RECONCILED" && <><form className="grid gap-3 border-t border-(--border) pt-3" onSubmit={e=>{ e.preventDefault(); receipt.mutate({path:`settlements/${id}/receipts`,body:{...filled(values(e.currentTarget)),kind,idempotencyKey:key}}); }}>
        <Field label="Jenis"><select className={input} value={kind} onChange={e=>choose(e.target.value)}><option value="RECEIPT">Uang masuk rekening</option><option value="ADJUSTMENT">Selisih yang sudah jelas penyebabnya</option></select></Field><div className="grid grid-cols-2 gap-3"><Field label="Nominal IDR"><input key={remaining} name="amount" className={input} required pattern="-?[1-9][0-9]*" defaultValue={remaining==="0"?"":remaining}/></Field><Field label="Tanggal"><input name="date" type="date" required defaultValue={today()} max={today()} className={input}/></Field></div>
        <Field label="Referensi mutasi"><input name="reference" className={input} required maxLength={120}/></Field>{kind==="ADJUSTMENT" && <Field label="Penjelasan"><input name="note" className={input} required minLength={3} maxLength={300}/></Field>}<Submit save={receipt}>Catat mutasi</Submit></form>
        <div className="grid gap-2 border-t border-(--border) pt-3"><Field label="Catatan perubahan status"><input className={input} value={note} onChange={e=>write(e.target.value)} maxLength={300}/></Field><div className="flex flex-wrap gap-2">{s.status==="SETTLED" && <Button disabled={note.trim().length<3 || state.isPending} onClick={()=>act("RECONCILE")}>Rekonsiliasi</Button>}
          {s.status==="DISPUTED"?<Button variant="outline" disabled={note.trim().length<3 || state.isPending} onClick={()=>act("RESOLVE")}>Selesaikan selisih</Button>:<Button variant="outline" disabled={note.trim().length<3 || state.isPending} onClick={()=>act("DISPUTE")}>Tandai berselisih</Button>}</div></div></>}</div></div>}</Modal>;
}
function Settlements() {
  const url = useUrl(), can = useCan();
  const offset = url.number("offset"), id = url.number("id");
  const {data,error} = useAdmin<ShopAdminData["settlements"]>("settlements?offset="+offset);
  const [adding,add] = useState(false);
  return <><RangeBar grouped={false}/><Section title="Settlement gateway" note="Tabel memuat semua batch. Rentang tanggal hanya berlaku untuk ekspor." action={<><Export report="settlements"/>{can("shop.finance.post") && <Button onClick={()=>add(true)}><Plus/>Batch</Button>}</>}>{!data?<State error={error}/>:<><Table label="Daftar settlement" head={["Referensi","Status","Seharusnya","Diterima","Sisa","Jatuh tempo"]} empty="Belum ada batch.">{data.rows.map(s=><tr key={s.id}>
    <td><button className={link} onClick={()=>url.set({id:s.id})}>{s.reference}</button><p className={muted}>{s.gateway}</p></td><td><Badge status={s.status}/></td><td>{currency(s.expected)}</td><td>{currency(s.received)}</td><td>{currency(s.remaining)}</td><td>{s.dueAt?when(s.dueAt):"—"}</td></tr>)}</Table><PageButtons offset={offset} more={data.more} go={n=>url.set({offset:n})}/></>}
    {adding && <CreateSettlement close={()=>add(false)}/>}{id>0 && <SettlementPage key={id} id={id} close={()=>url.set({id:""})}/>}</Section></>;
}
const reports = [["profit-loss","Laba rugi",true],["cash-flow","Arus kas",true],["daily","Ringkasan per periode"],["products","Penjualan dan laba per produk"],["categories","Penjualan per kategori"],["payment-methods","Performa metode bayar"],["supplier","Biaya dan saldo supplier"],["expenses","Beban"],["refunds","Refund"],["settlements","Settlement"],["payments","Pembayaran"],["journal","Jurnal"]] as const;
function Reports() {
  return <><RangeBar/><Section title="Laporan" note="Memuat semua data pada rentang, bukan hanya halaman yang tampil. Zona WITA."><ul className="divide-y divide-(--border)">{reports.map(([id,title,pdf])=><li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2.5"><span>{title}</span><span className="flex flex-wrap gap-2"><Export report={id} pdf={pdf}/></span></li>)}</ul></Section></>;
}
export function Finance() {
  const view = useUrl().get("view");
  return <><Views options={[["","Laba rugi"],["kas","Arus kas"],["jurnal","Buku besar"],["catatan","Beban dan top up"],["settlement","Settlement"],["laporan","Laporan"]]}/>{view==="kas"?<CashFlow/>:view==="jurnal"?<Journal/>:view==="catatan"?<Entries/>:view==="settlement"?<Settlements/>:view==="laporan"?<Reports/>:<ProfitLoss/>}</>;
}
