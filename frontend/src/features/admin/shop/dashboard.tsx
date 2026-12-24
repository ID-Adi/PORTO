"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Check as Tick, RefreshCw } from "lucide-react";
import type { ShopAdminData, ShopPermission } from "@porto/api";
import { Button } from "@/components/ui/button";
import { Badge, box, compact, currency, input, link, Me, muted, percent, Section, State, today, useAdmin, useCan, useSave, useUrl, when, type Report } from "./common";
import { RankChart, TimeChart } from "./charts";
import { ChatCount, Chats } from "./chats";
import { Finance } from "./finance";
import { Orders } from "./orders";
import { Payments } from "./payments";
import { Products } from "./products";
import { SettingsPanel } from "./settings";
import { Supplier } from "./supplier";

const tabs = [
  ["ringkasan","Ringkasan",null],["pesanan","Pesanan","shop.order.review"],["chat","Chat","shop.chat.manage"],["produk","Produk","shop.product.manage"],["supplier","Supplier","shop.supplier.sync"],
  ["pembayaran","Pembayaran","shop.order.review"],["keuangan","Keuangan","shop.finance.view"],["pengaturan","Pengaturan","shop.settings.manage"],
] as const satisfies readonly (readonly [string,string,ShopPermission|null])[];

/** Rentang dan pengelompokan dipakai bersama oleh ringkasan, grafik, jurnal dan ekspor. */
export function useRange() {
  const url = useUrl();
  const from = url.get("from") || today(29), to = url.get("to") || today(), group = url.get("group") || "day";
  const days = (Date.parse(to)-Date.parse(from))/86400000;
  return { from, to, group, valid: days>=0 && days<1100, search:`from=${from}&to=${to}`, url };
}
export function RangeBar({grouped=true}:{grouped?:boolean}) {
  const { from, to, group, valid, url } = useRange();
  const presets = [["7 hari",today(6)],["30 hari",today(29)],["Bulan ini",today().slice(0,7)+"-01"],["Tahun ini",today().slice(0,4)+"-01-01"]];
  return <div className="mb-4 grid gap-2">
    <div className="flex flex-wrap items-center gap-2">
      {presets.map(([t,start])=><Button key={t} size="sm" variant={from===start&&to===today()?"secondary":"outline"} aria-pressed={from===start&&to===today()} onClick={()=>url.set({from:start,to:today(),offset:0})}>{t}</Button>)}
      <input className={input+" w-36!"} aria-label="Mulai" type="date" max={today()} value={from} onChange={e=>url.set({from:e.target.value,offset:0},{replace:true})}/>
      <span aria-hidden>–</span>
      <input className={input+" w-36!"} aria-label="Sampai" type="date" max={today()} value={to} onChange={e=>url.set({to:e.target.value,offset:0},{replace:true})}/>
      {grouped && <select aria-label="Kelompok waktu" className={input+" w-auto!"} value={group} onChange={e=>url.set({group:e.target.value==="day"?"":e.target.value},{replace:true})}>
        <option value="day">Harian</option><option value="week">Mingguan</option><option value="month">Bulanan</option></select>}
    </div>
    {!valid && <p role="alert" className="text-rose-700">Tanggal akhir harus sesudah tanggal mulai, paling lama tiga tahun.</p>}
  </div>;
}

function Alerts() {
  const can = useCan(), url = useUrl();
  const [history,show] = useState(false);
  const alerts = useAdmin<ShopAdminData["alerts"]>("alerts?history="+history);
  const save = useSave(undefined,"Peringatan ditandai");
  const go = (kind: string) => {
    const target: Record<string,[string,string?]> = { LOW_BALANCE:["supplier"], BALANCE_DIFFERENCE:["supplier"], RATE_REQUIRED:["produk","kurs"], RATE_STALE:["produk","kurs"], RATE_JUMP:["produk","kurs"], RATE_SOURCE:["produk","kurs"], LOW_MARGIN:["produk"], PRICE_INCREASE:["produk"],
      SETTLEMENT_LATE:["keuangan","settlement"], SETTLEMENT_DIFFERENCE:["keuangan","settlement"], REFUND_RATIO:["pembayaran","refund"], FULFILLMENT_STUCK:["pengaturan","operasional"], TRANSACTION_DIFFERENCE:["pengaturan","operasional"] };
    const [tab,view] = target[kind] ?? ["pesanan"];
    url.set({tab,view,...(kind==="MANUAL_REVIEW" && {status:"MANUAL_REVIEW"})},{reset:true});
  };
  if (!alerts.data) return <State error={alerts.error}/>;
  const open = alerts.data.filter(a=>!a.resolvedAt && !a.acknowledgedBy);
  return <Section title="Peringatan" note={history?"100 terakhir termasuk yang sudah pulih":"Kondisi yang masih berlangsung"} action={<>
    <Button size="sm" variant="ghost" onClick={()=>show(!history)}>{history?"Yang aktif":"Riwayat"}</Button>
    {can("shop.order.review") && open.length>0 && <Button size="sm" variant="outline" disabled={save.isPending} onClick={()=>save.mutate({path:"alerts/acknowledge",body:{ids:open.map(a=>a.id)}})}><Tick/>Tandai diketahui</Button>}</>}>
    {!alerts.data.length ? <p className={muted}>Tidak ada peringatan aktif.</p> : <ul className="divide-y divide-(--border)">{alerts.data.map(a=><li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
      <Badge status={a.severity}/><button className={link+" min-w-0 flex-1 text-(--foreground)"} onClick={()=>go(a.kind)}>{a.message}</button>
      <span className={muted}>{a.resolvedAt?"Pulih "+when(a.resolvedAt,true):(a.acknowledgedBy?"Diketahui · ":"")+"sejak "+when(a.createdAt,true)}</span></li>)}</ul>}
  </Section>;
}

function Kpi({title,value,note,go}:{title:string;value:string;note:string;go:()=>void}) {
  return <button className={box+" group flex cursor-pointer flex-col text-left hover:border-(--primary) focus-visible:outline-2 focus-visible:outline-(--primary)"} onClick={go}>
    <span className="flex w-full items-center justify-between gap-1 text-xs font-medium text-(--muted-foreground)">{title}<ArrowUpRight className="size-3.5 shrink-0 opacity-50 group-hover:opacity-100"/></span>
    <span className={"mt-2 mb-1 block text-lg font-semibold tracking-tight tabular-nums wrap-anywhere sm:text-xl "+(value.startsWith("−")?"text-rose-700":"")}>{value}</span>
    <span className={muted}>{note}</span></button>;
}
export function pointLabel(date: string, group: string) {
  return new Date(date+"T00:00:00Z").toLocaleDateString("id-ID",{timeZone:"UTC",month:"short",...(group==="month"?{year:"2-digit"}:{day:"numeric"})});
}
function Overview() {
  const { search, group, valid, url } = useRange();
  const report = useAdmin<Report>(valid?`finance?${search}&group=${group}`:null);
  const r = report.data;
  const [supplier,choose] = useState(0);
  if (!r) return <><RangeBar/>{valid && <State error={report.error}/>}</>;
  const t = r.total, p = r.position;
  const journal = (account: string) => () => url.set({tab:"keuangan",view:"jurnal",account},{reset:true});
  const account = r.accounts.find(a=>a.id===supplier) ?? r.accounts.find(a=>r.balanceHistory.some(b=>b.providerId===a.id)) ?? r.accounts[0];
  const points = (pick: (d: Report["daily"][number]) => string[]) => r.daily.map(d=>({label:pointLabel(d.date,group),values:pick(d)}));
  return <><RangeBar/><div className={"grid min-w-0 gap-4 transition-opacity "+(report.isPlaceholderData?"opacity-60":"")}>
    {report.error && <p role="alert" className="text-rose-700">Gagal memperbarui. {report.error.message}</p>}
    <p className={muted}>Zona WITA · Data jurnal sampai {r.dataAsOf?when(r.dataAsOf,true):"belum ada"} · Klik angka untuk melihat transaksinya</p>
    <div className="grid min-w-0 grid-cols-2 gap-3 xl:grid-cols-4">
      <Kpi title="Penjualan neto" value={currency(t.sales)} note={t.units+" unit diserahkan, setelah diskon dan retur"} go={journal("4100")}/>
      <Kpi title="HPP" value={currency(t.cost)} note="Modal aktual unit diserahkan" go={journal("5100")}/>
      <Kpi title="Laba kotor" value={currency(t.grossProfit)} note={"Margin "+percent(t.grossMargin)} go={()=>url.set({tab:"keuangan"},{reset:true})}/>
      <Kpi title="Laba operasi" value={currency(t.profit)} note={"Margin "+percent(t.operatingMargin)} go={()=>url.set({tab:"keuangan"},{reset:true})}/>
      <Kpi title="Pembayaran masuk" value={currency(t.receipts)} note="Dari pelanggan, termasuk biaya" go={()=>url.set({tab:"pembayaran"},{reset:true})}/>
      <Kpi title="Refund selesai" value={currency(t.refunds)} note="Dikembalikan ke pelanggan" go={()=>url.set({tab:"pembayaran",view:"refund"},{reset:true})}/>
      <Kpi title="Kas akhir periode" value={currency(p.cash)} note="Saldo buku kas dan bank" go={()=>url.set({tab:"keuangan",view:"kas"},{reset:true})}/>
      <Kpi title="Pending settlement" value={currency(p.receivable)} note="Piutang gateway belum cair" go={()=>url.set({tab:"keuangan",view:"settlement"},{reset:true})}/>
      <Kpi title="Kewajiban fulfillment" value={currency(p.customerLiability)} note="Dibayar tetapi belum diserahkan" go={()=>url.set({tab:"pesanan",status:"PROCESSING"},{reset:true})}/>
      <Kpi title="Utang refund" value={currency(p.refundPayable)} note="Disetujui, belum terkirim" go={()=>url.set({tab:"pembayaran",view:"refund"},{reset:true})}/>
      <Kpi title="Saldo supplier" value={account?.actual?compact(account.actual)+" USDT":"Belum dicek"} note={account?`${account.name} · buku ${compact(account.balance)}`:"Belum ada supplier"} go={()=>url.set({tab:"supplier"},{reset:true})}/>
      <Kpi title="Beban operasi" value={currency((BigInt(t.expenses)+BigInt(t.merchantFees)).toString())} note="Operasional dan biaya gateway" go={()=>url.set({tab:"keuangan",view:"catatan"},{reset:true})}/>
    </div>
    <Alerts/>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{([["Menunggu bayar",r.counts.waiting,"WAITING_PAYMENT"],["Diproses",r.counts.processing,"PROCESSING"],["Sebagian selesai",r.counts.partial,"PARTIALLY_COMPLETED"],["Perlu tinjauan",r.counts.review,"MANUAL_REVIEW"]] as const).map(([k,v,status])=>
      <button key={k} className={box+" flex cursor-pointer items-center justify-between gap-2 py-3! hover:border-(--primary)"} onClick={()=>url.set({tab:"pesanan",status},{reset:true})}><span className="text-left">{k}</span><b className="tabular-nums">{v}</b></button>)}</div>
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      <TimeChart title="Pendapatan dan laba" note="Penjualan neto dibanding laba operasi" series={["Pendapatan","Laba operasi"]} points={points(d=>[d.sales,d.profit])}/>
      <TimeChart title={{day:"Penjualan harian",week:"Penjualan mingguan",month:"Penjualan bulanan"}[group] ?? "Penjualan"} kind="bar" series={["Penjualan neto"]} points={points(d=>[d.sales])}/>
      <TimeChart title={{day:"Laba harian",week:"Laba mingguan",month:"Laba bulanan"}[group] ?? "Laba"} note={group!=="month"?"Pilih Bulanan untuk laba per bulan":undefined} kind="bar" series={["Laba operasi"]} points={points(d=>[d.profit])}/>
      <TimeChart title="Belanja supplier" note="Nilai pembelian dalam IDR sesuai biaya perolehan" kind="bar" series={["Pembelian"]} points={points(d=>[d.purchases])}/>
      <TimeChart title="Tren refund" kind="bar" series={["Refund selesai"]} points={points(d=>[d.refunds])}/>
      <div className="relative min-w-0">
        <TimeChart title={"Histori saldo"+(account?" "+account.name:"")} note="USDT pada setiap pengecekan" series={["Saldo aktual","Saldo buku"]} format={v=>v==null?"Gagal dibaca":compact(v)+" USDT"} empty="Belum ada pengecekan saldo pada periode ini."
          points={r.balanceHistory.filter(b=>b.providerId===account?.id).map(b=>({label:when(b.at,true),values:[b.actual,b.book]}))}/>
        {r.accounts.length>1 && <select aria-label="Supplier pada grafik" className={input+" mt-2"} value={account?.id} onChange={e=>choose(Number(e.target.value))}>{r.accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>}
      </div>
      <RankChart title="Produk teratas" note="Penjualan setelah diskon" rows={r.products.filter(x=>BigInt(x.sales)>0).map(x=>({label:x.name,value:x.sales,detail:x.units+" unit"}))}/>
      <RankChart title="Metode pembayaran" note="Total diterima" rows={r.paymentMethods.map(x=>({label:x.method,value:x.amount,detail:x.count+" transaksi"}))}/>
      <RankChart title="Distribusi beban" note="Beban operasional per kategori" rows={r.expenses.map(x=>({label:x.category,value:x.amount}))}/>
    </div>
  </div></>;
}

export function ShopAdmin() {
  const url = useUrl();
  const client = useQueryClient();
  const me = useAdmin<{permissions:ShopPermission[];demo:boolean}>("me");
  if (!me.data) return <State error={me.error}/>;
  const held = me.data.permissions;
  const allowed = tabs.filter(([id,,p])=>id==="ringkasan" ? held.includes("shop.finance.view") : !p || held.includes(p));
  const tab = allowed.find(([id])=>id===url.get("tab"))?.[0] ?? allowed[0]?.[0];
  return <Me value={held}><div className="min-w-0 text-sm">
    <h1 className="sr-only">PAWA Shop</h1>
    {me.data.demo && <p className={muted+" mb-3"}>Mode simulasi · Tidak ada pembayaran atau pembelian nyata</p>}
    <div className="mb-5 flex items-start gap-3 border-b border-(--border)"><nav className="flex min-w-0 flex-1 gap-5 overflow-x-auto pt-2" aria-label="Navigasi Shop">
      {allowed.map(([id,title])=><button key={id} aria-current={tab===id?"page":undefined} onClick={()=>url.set({tab:id},{reset:true})}
        className="shrink-0 cursor-pointer border-b-2 border-transparent pb-3 font-medium text-(--muted-foreground) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--primary) aria-[current]:border-(--primary) aria-[current]:text-(--primary)">{title}{id==="chat" && <ChatCount/>}</button>)}
    </nav><Button variant="outline" size="icon" aria-label="Perbarui data" onClick={()=>client.invalidateQueries({queryKey:["admin-shop"]})}><RefreshCw/></Button></div>
    {!tab ? <p className={box}>Akun ini belum punya izin untuk bagian mana pun.</p> : {
      ringkasan:<Overview/>, pesanan:<Orders/>, chat:<Chats/>, produk:<Products/>, supplier:<Supplier/>, pembayaran:<Payments/>, keuangan:<Finance/>, pengaturan:<SettingsPanel/>,
    }[tab]}
  </div></Me>;
}
