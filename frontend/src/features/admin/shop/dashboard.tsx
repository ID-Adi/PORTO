"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Banknote, ChartNoAxesCombined, CircleCheck, CreditCard, Download, RefreshCw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/features/admin/components/page-header";
import { box, currency, heading, input, muted, State, today, useAdmin, when, type Report } from "./common";
import { Finance, exportReport } from "./finance";
import { Methods, Orders, Stock } from "./operations";

const tabs = ["Ringkasan","Pesanan","Produk","Keuangan","Supplier","Pembayaran"] as const;
type Tab = typeof tabs[number];
function Trends({r}:{r:Report}) {
  const [selected,set] = useState<number>();
  const points = r.daily;
  const active = selected !== undefined ? points[selected] : undefined;
  const max = points.reduce((v,d)=>BigInt(d.sales)>v?BigInt(d.sales):v,BigInt(1));
  return <section className={box}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className={heading}>Penjualan harian</h2>
      <span className={muted}>{active ? when(active.date)+" · "+currency(active.sales) : "Pesanan selesai · WITA"}</span>
    </div>
    <div className="relative mt-4 flex h-40 items-end gap-0.5 border-b border-(--border) sm:gap-1.5" onMouseLeave={()=>set(undefined)}>
      {[0,25,50,75].map(top=><span key={top} className="pointer-events-none absolute w-full border-t border-dashed border-(--border)" style={{top:top+"%"}}/>)}
      {points.map((d,i)=><button key={d.date} aria-label={when(d.date)+" "+currency(d.sales)}
        className="group relative flex h-full min-w-0 flex-1 cursor-pointer items-end justify-center"
        onMouseEnter={()=>set(i)} onClick={()=>set(i)} onFocus={()=>set(i)}>
        <span className={"w-full max-w-14 rounded-t-sm group-hover:bg-blue-800 "+(i===selected?"bg-blue-800":"bg-(--primary)")}
          style={{height:Number(BigInt(d.sales)*BigInt(10000)/max)/100+"%"}}/>
      </button>)}
      {!BigInt(r.total.sales) && <p className={muted+" pointer-events-none absolute inset-0 grid place-items-center"}>Belum ada penjualan selesai.</p>}
    </div>
    <div className={"mt-2 flex justify-between "+muted}><span>{when(points[0].date)}</span>
      {points.length>1 && <span>{when(points[points.length-1].date)}</span>}</div>
  </section>;
}

function Overview({r,navigate}:{r:Report;navigate:(t:Tab,review?:boolean)=>void}) {
  const t = r.total;
  const cards = [
    ["Penjualan",currency(t.sales),"Sesudah diskon",ChartNoAxesCombined],
    ["Penerimaan",currency(t.receipts),"Semua pembayaran masuk",Wallet],
    ["Laba operasional",currency(t.profit),"Setelah modal, biaya & refund",Banknote],
    ["Dana dikembalikan",currency(t.refunds),"Refund selesai",CreditCard],
  ] as const;
  return <div className="grid min-w-0 gap-4">
    <div className="grid min-w-0 grid-cols-2 gap-3 xl:grid-cols-4">
      {cards.map(([title,value,note,Icon])=>
        <button key={title} className={box+" cursor-pointer text-left hover:border-(--primary)"} onClick={()=>navigate("Keuangan")}>
          <span className="flex items-center justify-between gap-1 text-xs font-medium text-(--muted-foreground) sm:text-sm">{title}<Icon className="size-4 shrink-0 text-(--primary)"/></span>
          <span className={"mt-3 mb-1 block text-lg font-semibold tracking-tight tabular-nums wrap-anywhere sm:text-2xl "+(value.includes("-")?"text-rose-700":"")}>{value}</span>
          <span className={muted}>{note}</span>
        </button>)}
    </div>
    <div className="grid min-w-0 gap-4 lg:grid-cols-[1.8fr_1fr]">
      <Trends r={r}/>
      <section className={box}>
        <h2 className={heading+" mb-3"}>Operasional saat ini</h2>
        <button className="flex w-full cursor-pointer items-center justify-between rounded-lg bg-amber-50 p-3 font-medium text-amber-900" onClick={()=>navigate("Pesanan",true)}>
          Perlu tinjauan <span className="flex items-center gap-2">{r.counts.review}<ArrowUpRight className="size-4"/></span>
        </button>
        <div className="mt-3 grid gap-3 px-1">
          {Object.entries({"Menunggu pembayaran":r.counts.waiting,"Sedang diproses":r.counts.processing,"Pelanggan unik":r.counts.customers}).map(([k,v])=>
            <p className="flex justify-between" key={k}><span className="text-(--muted-foreground)">{k}</span><b>{v}</b></p>)}
          <p className="flex items-center gap-1.5 border-t border-(--border) pt-3"><CircleCheck className="size-4 text-emerald-600"/>{t.completed} selesai dalam periode ini</p>
        </div>
      </section>
    </div>
    <Orders recent/>
  </div>;
}

export function ShopAdmin() {
  const [tab,setTab] = useState<Tab>("Ringkasan");
  const [review,flag] = useState(false);
  const [range,change] = useState(()=>({from:today(6),to:today()}));
  const query = useQueryClient();
  const valid = range.from && range.to && range.from<=range.to && Date.parse(range.to)-Date.parse(range.from)<93*86400000;
  const path = "finance?from="+range.from+"&to="+range.to;
  const report = useAdmin<Report>(valid?path:"finance?from="+today()+"&to="+today());
  const r = report.data;
  const dated = ["Ringkasan","Keuangan","Supplier"].includes(tab);
  function navigate(next:Tab,review=false) { setTab(next);flag(review); }
  return <div className="min-w-0 text-sm">
    <PageHeader title="PAWA Shop" description={r?.demo?"Mode simulasi · Tidak ada pembayaran atau pembelian nyata":"Operasional dan keuangan toko"}
      action={<>
        <Button variant="outline" size="icon" aria-label="Perbarui data" onClick={()=>query.invalidateQueries({queryKey:["admin-shop"]})}>
          <RefreshCw className={report.isFetching?"animate-spin":""}/>
        </Button>
        {dated && tab!=="Supplier" && <Button disabled={!r || !valid} onClick={()=>r && exportReport(r)}><Download/>Ekspor CSV</Button>}
      </>}/>
    <nav className="mb-5 flex gap-5 overflow-x-auto border-b border-(--border)" aria-label="Navigasi Shop">
      {tabs.map(t=><button key={t} aria-current={tab===t?"page":undefined} onClick={()=>navigate(t)}
        className="shrink-0 cursor-pointer border-b-2 border-transparent pb-3 font-medium text-(--muted-foreground) aria-[current]:border-(--primary) aria-[current]:text-(--primary)">{t}</button>)}
    </nav>
    {dated && <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {[7,30].map(days=><Button key={days} variant={range.from===today(days-1)&&range.to===today()?"secondary":"outline"} onClick={()=>change({from:today(days-1),to:today()})}>{days} hari</Button>)}
        <Button variant="outline" onClick={()=>change({from:today().slice(0,7)+"-01",to:today()})}>Bulan ini</Button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <input className={input+" w-36"} aria-label="Mulai" type="date" max={today()} value={range.from} onChange={e=>change({...range,from:e.target.value})}/>
        <span>–</span>
        <input className={input+" w-36"} aria-label="Sampai" type="date" max={today()} value={range.to} onChange={e=>change({...range,to:e.target.value})}/>
      </div>
    </div>}
    {report.isError && <p className="mb-4 text-rose-700" role="alert">Gagal memperbarui ringkasan. {report.error.message}</p>}
    {dated && (!valid?<p>Gunakan rentang tanggal 1–93 hari.</p>:!r?<State error={report.error}/>:
      tab==="Ringkasan"?<Overview r={r} navigate={navigate}/>:<Finance key={tab} r={r} supplier={tab==="Supplier"}/>)}
    {tab==="Pesanan" && <Orders key={String(review)} review={review}/>}
    {tab==="Produk" && <Stock/>}
    {tab==="Pembayaran" && <Methods/>}
  </div>;
}
