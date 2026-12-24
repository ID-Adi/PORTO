import { SupplierPanel } from "./supplier";
import { useState } from "react";
import { Download, Plus, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { box, compact, currency, heading, input, Modal, muted, Row, table, today, useKey, useSave, when, type Report } from "./common";

type Entry = Report["adjustments"][number];
type Mode = "EXPENSE" | "TOPUP" | "RATE" | Entry;
function EntryForm({mode,r,close}:{mode:Mode;r:Report;close:()=>void}) {
  const save = useSave(close);
  const idempotencyKey = useKey();
  const reverse = typeof mode === "object";
  const title = reverse ? "Koreksi catatan" : mode === "RATE" ? "Perbarui kurs USDT" : mode === "TOPUP" ? "Catat top up" : "Catat pengeluaran";
  return <Modal title={title} close={close}>
    <form className="grid gap-4 [&_label]:grid [&_label]:gap-1.5" onSubmit={e=>{
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget));
      if (reverse) save.mutate({path:"entries/"+mode.id+"/reverse",body:{note:data.note,idempotencyKey}});
      else if (mode === "RATE") save.mutate({path:"rates",body:data});
      else save.mutate({path:"entries",body:{...data,kind:mode,idempotencyKey,...(mode === "TOPUP" && {providerId:Number(data.providerId)})}});
    }}>
      {reverse ? <p>Balikkan pencatatan <b>{mode.note}</b> senilai {currency(mode.amount)} hari ini. Catatan asli tetap tersimpan.</p> :
        mode === "RATE" ? <>
          <label>Harga 1 USDT dalam IDR<input name="rate" defaultValue={r.rate?.split(".")[0]} className={input} inputMode="numeric" required pattern="[1-9][0-9]{0,18}" /></label>
          <p className={muted}>Kurs berlaku untuk transaksi baru. Harga tetap dan invoice lama tidak berubah.</p></> :
          <>
            <label>Tanggal (WITA)<input className={input} type="date" name="date" required defaultValue={today()} max={today()} /></label>
            {mode === "TOPUP" ? <>
              <label>Supplier<select className={input} name="providerId" required>{r.accounts.map(a=><option value={a.id} key={a.id}>{a.name}</option>)}</select></label>
              <label>USDT diterima<input className={input} name="usdt" inputMode="decimal" required placeholder="100.50" pattern="[0-9]+([.][0-9]+)?" /></label>
              <p className={muted}>Pencatatan internal saja. Tidak ada uang yang ditransfer.</p></> :
              <label>Kategori<select className={input} name="category">{["Server","Pemasaran","Operasional","Lainnya"].map(v=><option key={v}>{v}</option>)}</select></label>}
            <label>Nominal IDR<input className={input} name="amount" inputMode="numeric" required pattern="[1-9][0-9]*" placeholder="150000" /></label>
          </>}
      {mode !== "RATE" && <label>{reverse?"Alasan koreksi":"Keterangan"}<input name="note" className={input} required minLength={3} maxLength={220} /></label>}
      {save.error && <p role="alert">{save.error.message}</p>}
      <Button disabled={save.isPending} type="submit">{save.isPending?"Menyimpan…":title}</Button>
    </form>
  </Modal>;
}

export function exportReport(r:Report) {
  const rows = [["Tanggal WITA","Penerimaan IDR","Ganda","Biaya pelanggan","Biaya merchant","Penjualan setelah diskon","Diskon","Modal","Refund dibayar","Refund penjualan","Operasional","Top up IDR","Hasil operasional","Pesanan selesai"],
    ...r.daily.map(d=>[d.date,d.receipts,d.duplicate,d.customerFees,d.merchantFees,d.sales,d.discounts,d.cost,d.refunds,d.salesReturns,d.expenses,d.topups,d.profit,d.completed])];
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\uFEFF"+rows.map(row=>row.join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
  link.download = "PAWA-"+r.daily[0].date+"-"+r.daily[r.daily.length-1].date+".csv";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

export function Finance({r,supplier=false}:{r:Report;supplier?:boolean}) {
  const [mode,setMode] = useState<Mode|null>(null);
  const t = r.total;
  const sync = useSave();
  const rows = r.adjustments.filter(e=>!supplier || e.kind==="TOPUP");
  const minus = (n:string)=>currency((-BigInt(n)).toString());
  return <div className="grid gap-4">
    {!supplier && <div className="grid gap-4 lg:grid-cols-2">
      <section className={box}>
        <h2 className={heading+" mb-3"}>Laba operasional</h2>
        <Row label="Penjualan setelah diskon" value={currency(t.sales)} />
        <Row label="Modal produk selesai" value={minus(t.cost)} />
        <Row label="Laba kotor" value={currency((BigInt(t.sales)-BigInt(t.cost)).toString())} bold />
        <Row label="Biaya merchant" value={minus(t.merchantFees)} />
        <Row label="Refund penjualan selesai" value={minus(t.salesReturns)} />
        <Row label="Beban operasional" value={minus(t.expenses)} />
        <Row label="Hasil operasional" value={currency(t.profit)} bold />
        <p className={muted+" mt-3"}>Penjualan diakui saat pesanan selesai. Diskon {currency(t.discounts)} sudah diperhitungkan.</p>
      </section>
      <section className={box}>
        <h2 className={heading+" mb-3"}>Arus dana transaksi</h2>
        <Row label="Semua pembayaran diterima" value={currency(t.receipts)} />
        <Row label="Di antaranya pembayaran ganda" value={currency(t.duplicate)} />
        <Row label="Biaya dibayar pelanggan" value={currency(t.customerFees)} />
        <Row label="Semua refund selesai" value={minus(t.refunds)} />
        <Row label="Biaya merchant" value={minus(t.merchantFees)} />
        <Row label="Biaya pelanggan ke gateway" value={minus(t.customerFees)} />
        <Row label="Penerimaan setelah potongan" value={currency((BigInt(t.receipts)-BigInt(t.refunds)-BigInt(t.merchantFees)-BigInt(t.customerFees)).toString())} bold />
        <Row label="Top up supplier tercatat" value={currency(t.topups)} />
        <p className={muted+" mt-2"}>Penerimaan mencakup pesanan yang masih diproses. Top up dicatat terpisah dari beban.</p>
      </section>
    </div>}
    {supplier && <SupplierPanel />}
    {supplier && <section className={box}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div><h2 className={heading}>Saldo buku supplier</h2><p className={muted}>Sampai akhir periode · Top up dikurangi USDT untuk produk terkirim.</p></div>
        <Button variant="outline" onClick={()=>setMode("RATE")}>Kurs saat ini · Rp{compact(r.rate??"0")}</Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">{r.accounts.map(a=><div key={a.id} className={box}>
        <h3 className="font-semibold">{a.name} · {a.active?"Aktif":"Nonaktif"}</h3>
        <div className="my-2 text-2xl font-semibold">{compact(a.balance)} USDT</div>
        <Row label="Total top up" value={compact(a.funded)} /><Row label="Terpakai" value={compact(a.spent)} />
        <p className={muted}>Sinkronisasi terakhir · {a.sync?when(a.sync,true):"Belum tersedia"}</p>
        {a.code==="demo" && r.demo && <Button className="mt-3" variant="outline" disabled={sync.isPending} onClick={()=>sync.mutate({path:"sync-demo",body:{}})}>Sinkronkan katalog demo</Button>}
      </div>)}</div>
      <p className={muted+" mt-4"}>Pengecekan saldo aktual tidak mengubah saldo buku. Saldo buku bisa negatif jika top up belum dicatat.</p>
    </section>}
    <section className={box}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className={heading}>{supplier?"Riwayat top up":"Catatan keuangan"}</h2>
        <div className="flex flex-wrap gap-2">
          {!supplier && <Button variant="outline" onClick={()=>exportReport(r)}><Download/>CSV harian</Button>}
          <Button disabled={!r.accounts.length} variant="outline" onClick={()=>setMode("TOPUP")}><Plus/>Top up</Button>
          {!supplier && <Button onClick={()=>setMode("EXPENSE")}><Plus/>Pengeluaran</Button>}
        </div>
      </div>
      {!rows.length ? <p className={muted}>Belum ada catatan dalam periode ini.</p> : <div className="overflow-x-auto">
        <table className={table}><thead><tr><th>Tanggal</th><th>Keterangan</th><th>Kategori</th><th>USDT</th><th>Nominal</th><th>Koreksi</th></tr></thead>
          <tbody>{rows.map(e=><tr key={e.id}><td>{when(e.at)}</td><td className="max-w-64 truncate" title={e.note}>{e.note}</td><td>{e.provider??e.category}</td>
            <td>{e.kind==="TOPUP"?compact(e.usdt):"—"}</td><td>{currency(e.amount)}</td>
            <td>{e.reversalOf?"Pembalik #"+e.reversalOf:e.reversed?"Dikoreksi":<Button variant="ghost" size="sm" onClick={()=>setMode(e)}><Undo2/>Koreksi</Button>}</td></tr>)}</tbody>
        </table></div>}
    </section>
    {mode && <EntryForm mode={mode} r={r} close={()=>setMode(null)}/>}
  </div>;
}
