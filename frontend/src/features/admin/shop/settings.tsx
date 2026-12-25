import { useState } from "react";
import type { ShopAdminData, ShopPermission } from "@porto/api";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Check, duration, Field, input, Modal, muted, PageButtons, query, Row, Section, State, Submit, Table, useAdmin, useSave, useUrl, values, Views, when } from "./common";
import { Methods } from "./payments";

type Data = ShopAdminData["settings"];
function Store() {
  const {data,error} = useAdmin<Data>("settings");
  return !data?<State error={error}/>:<Form key={data.version} data={data}/>;
}
function Form({data}:{data:Data}) {
  const save = useSave(undefined,"Pengaturan disimpan");
  const s = data.settings;
  const field = (name: string, label: string, value: string|number, hint?: string, type = "decimal") => <Field label={label} hint={hint}><input name={name} className={input} required={name!=="supportEmail"} inputMode={type==="text"?"text":type==="email"?"email":"decimal"} type={type==="email"?"email":"text"} defaultValue={value}/></Field>;
  return <form className="grid gap-4" onSubmit={e=>{ e.preventDefault(); const d = values(e.currentTarget); const n = (k: string) => Number(d[k]);
    save.mutate({path:"settings",method:"PUT",body:{version:data.version,settings:{ storeName:d.storeName, supportEmail:d.supportEmail, minimumProfit:d.minimumProfit, minimumMargin:d.minimumMargin, maximumCostIncrease:d.maximumCostIncrease, roundingStep:n("roundingStep"), rateBuffer:d.rateBuffer, rateMaxAgeHours:n("rateMaxAgeHours"),
      autoRate:"autoRate" in d, autoReprice:"autoReprice" in d, quoteMinutes:n("quoteMinutes"), refundFourEyes:"refundFourEyes" in d, settlementDays:n("settlementDays"), alerts:{supplierBalance:d.supplierBalance,balanceDifference:d.balanceDifference,priceIncrease:d.priceIncrease,refundRatio:d.refundRatio,fulfillmentMinutes:n("fulfillmentMinutes")} }}}); }}>
    <p className={muted}>Versi {data.version}{data.updatedAt?" · diubah "+when(data.updatedAt,true):" · nilai bawaan"}. Perubahan berlaku untuk quote baru.</p>
    <div className="grid items-start gap-4 lg:grid-cols-2"><Section title="Toko"><div className="grid gap-4">{field("storeName","Nama toko",s.storeName,undefined,"text")}{field("supportEmail","Email bantuan",s.supportEmail,undefined,"email")}{field("quoteMinutes","Masa berlaku harga checkout (menit)",s.quoteMinutes)}{field("settlementDays","Hari pencairan gateway",s.settlementDays)}<Check name="refundFourEyes" defaultChecked={s.refundFourEyes} label="Refund harus disetujui orang lain"/></div></Section>
      <Section title="Aturan harga"><div className="grid gap-4 sm:grid-cols-2">{field("minimumProfit","Laba minimum IDR",s.minimumProfit)}{field("minimumMargin","Margin minimum %",s.minimumMargin)}{field("maximumCostIncrease","Kenaikan modal maksimum %",s.maximumCostIncrease,"Di atas ini perlu persetujuan")}{field("roundingStep","Pembulatan harga IDR",s.roundingStep)}{field("rateBuffer","Buffer kurs %",s.rateBuffer)}{field("rateMaxAgeHours","Umur maksimum kurs (jam)",s.rateMaxAgeHours,"Lewat dari ini penjualan berhenti")}<Check name="autoRate" defaultChecked={s.autoRate} label="Perbarui kurs USDT otomatis tiap jam"/><Check name="autoReprice" defaultChecked={s.autoReprice} label="Harga otomatis mengikuti modal baru"/></div></Section>
      <Section title="Ambang peringatan"><div className="grid gap-4 sm:grid-cols-2">{field("supplierBalance","Saldo supplier minimum USDT",s.alerts.supplierBalance)}{field("balanceDifference","Toleransi selisih saldo USDT",s.alerts.balanceDifference)}{field("priceIncrease","Kenaikan harga supplier %",s.alerts.priceIncrease)}{field("refundRatio","Rasio refund 30 hari %",s.alerts.refundRatio)}{field("fulfillmentMinutes","Pengiriman macet setelah (menit)",s.alerts.fulfillmentMinutes)}</div></Section></div>
    <Submit save={save}>Simpan pengaturan</Submit></form>;
}

const rights: [ShopPermission,string][] = [["shop.order.review","Lihat dan tinjau pesanan"],["shop.delivery.reveal","Buka isi pengiriman"],["shop.chat.manage","Baca dan balas chat"],["shop.product.manage","Kelola produk"],["shop.pricing.manage","Kelola harga dan kurs"],["shop.supplier.sync","Kelola supplier"],["shop.refund.request","Ajukan refund"],["shop.refund.approve","Setujui refund"],["shop.finance.view","Lihat keuangan"],["shop.finance.post","Catat keuangan"],["shop.finance.reverse","Balikkan catatan"],["shop.settings.manage","Kelola pengaturan"]];
function Staff() {
  const {data,error} = useAdmin<ShopAdminData["staff"]>("staff");
  const [edit,set] = useState<ShopAdminData["staff"][number]|"new">();
  const save = useSave(()=>set(undefined),"Hak akses disimpan");
  const s = edit==="new"?undefined:edit;
  return <Section title="Hak akses" note="Admin tanpa baris di sini memegang semua izin kecuali membuka isi kiriman dari supplier. Isi yang dikirim manual tetap bisa dibuka." action={<Button onClick={()=>{ save.reset(); set("new"); }}><Plus/>Akses</Button>}>{!data?<State error={error}/>:<Table label="Hak akses" head={["Akun","Izin","Diubah",""]} empty="Belum ada akses khusus.">{data.map(r=><tr key={r.userId}><td>{r.name}<p className={muted}>{r.email}</p></td><td className="max-w-md whitespace-normal">{r.permissions.map(p=>rights.find(([k])=>k===p)?.[1] ?? p).join(", ") || "Tidak ada"}</td><td>{when(r.updatedAt)}</td>
    <td><Button size="sm" variant="outline" onClick={()=>{ save.reset(); set(r); }}>Ubah</Button><Button size="sm" variant="ghost" disabled={save.isPending} onClick={()=>window.confirm("Hapus akses khusus "+r.email+"? Akun kembali ke hak bawaannya.") && save.mutate({path:"staff",method:"PUT",body:{email:r.email,permissions:null}})}>Hapus</Button></td></tr>)}</Table>}
    {edit && <Modal title={s?"Ubah akses":"Tambah akses"} close={()=>set(undefined)}><form className="grid gap-4" onSubmit={e=>{ e.preventDefault(); const d = values(e.currentTarget); save.mutate({path:"staff",method:"PUT",body:{email:d.email,permissions:rights.map(([k])=>k).filter(k=>k in d)}}); }}><Field label="Email akun" hint="Akun harus sudah terdaftar"><input name="email" type="email" className={input} required readOnly={!!s} defaultValue={s?.email}/></Field>
      <fieldset className="grid sm:grid-cols-2"><legend className="font-medium">Izin</legend>{rights.map(([k,t])=><Check key={k} name={k} label={t} defaultChecked={s?.permissions.includes(k)}/>)}</fieldset><Submit save={save}>Simpan akses</Submit></form></Modal>}</Section>;
}
function Audit() {
  const url = useUrl(), offset = url.number("offset");
  const {data,error} = useAdmin<{rows:{id:number;actor:string;action:string;entity:string;details:unknown;createdAt:string}[];more:boolean}>("audit"+query({limit:25,offset}));
  return <Section title="Audit log" note="Hanya bertambah, tidak bisa diubah dari panel">{!data?<State error={error}/>:<><Table label="Audit log" head={["Waktu","Tindakan","Objek","Aktor","Rincian"]} empty="Belum ada catatan.">{data.rows.map(a=><tr key={a.id} className="align-top"><td>{when(a.createdAt,true)}</td><td>{a.action}</td><td>{a.entity}</td><td className="max-w-32 truncate" title={a.actor}>{a.actor}</td>
    <td>{a.details!=null && <details><summary className="cursor-pointer">Lihat</summary><pre className="mt-1 max-w-96 text-xs wrap-anywhere whitespace-pre-wrap">{JSON.stringify(a.details,null,2)}</pre></details>}</td></tr>)}</Table><PageButtons offset={offset} more={data.more} go={n=>url.set({offset:n})}/></>}</Section>;
}
const counters: [string,string,("seconds")?][] = [["jobs","Pengiriman dalam antrean"],["oldestJobSeconds","Antrean tertua","seconds"],["expiredLeases","Lease kedaluwarsa"],["deadJobs","Job berhenti, perlu tinjauan"],["manualReview","Pesanan perlu tinjauan"],["fulfillmentSeconds","Rata-rata pengiriman 30 hari","seconds"],["openPayments","Pembayaran terbuka"],["oldestPaymentSeconds","Pembayaran terbuka tertua","seconds"],["webhookRetry","Webhook menunggu ulang"],["webhookRejected24h","Webhook ditolak 24 jam"],
  ["refundQueue","Refund dalam antrean"],["refundHeld","Refund ditahan"],["emailQueue","Email dalam antrean"],["emailDead","Email berhenti dicoba"],["syncFailed24h","Sinkronisasi gagal 24 jam"],["supplierRequests15m","Permintaan supplier 15 menit"],["unpostedPayments","Pembayaran belum terjurnal"],["settlementDisputed","Settlement berselisih"]];
function Operations() {
  const {data:o,error} = useAdmin<ShopAdminData["operations"]>("operations");
  const evaluate = useSave(undefined,"Peringatan dievaluasi");
  if (!o) return <State error={error}/>;
  return <div className="grid items-start gap-4 lg:grid-cols-2"><Section title="Antrean dan galat" note={`Mode ${o.mode} · ${when(o.checkedAt,true)}`} action={<Button size="sm" variant="outline" disabled={evaluate.isPending} onClick={()=>evaluate.mutate({path:"alerts/evaluate",body:{}})}>Evaluasi peringatan</Button>}>{counters.map(([k,t,unit])=><Row key={k} label={t} value={unit?duration(o.counts[k]):o.counts[k] ?? 0}/>)}<Row label="Pemutus supplier" value={o.supplierCircuitOpen?"Terbuka, permintaan ditahan":"Normal"}/></Section>
    <div className="grid gap-4"><Section title="Proses"><Table label="Detak proses" head={["Proses","Terakhir","Status"]} empty="Belum ada proses yang melapor.">{o.heartbeats.map(h=><tr key={h.name}><td>{h.name}</td><td>{when(h.at,true)}</td><td>{h.stale?<Badge status="WARNING"/>:"Hidup"}</td></tr>)}</Table></Section>
      <Section title="Latensi API" note="Sejak backend terakhir dimulai"><Row label="Sampel" value={o.latency.samples}/><Row label="Median" value={o.latency.p50===null?"—":o.latency.p50+" ms"}/><Row label="Persentil 95" value={o.latency.p95===null?"—":o.latency.p95+" ms"}/><Row label="Respons 5xx" value={o.latency.errors}/></Section></div></div>;
}
export function SettingsPanel() {
  const view = useUrl().get("view");
  return <><Views options={[["","Toko dan harga"],["metode","Metode bayar"],["akses","Hak akses"],["audit","Audit log"],["operasional","Operasional"]]}/>{view==="metode"?<Methods/>:view==="akses"?<Staff/>:view==="audit"?<Audit/>:view==="operasional"?<Operations/>:<Store/>}</>;
}
