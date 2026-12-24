import { useState } from "react";
import type { AdminOrders, AdminOrder, AdminStock, AdminMethods } from "@porto/api";
import { ChevronRight, Pencil, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, box, currency, heading, input, Modal, muted, PageButtons, Row, State, table, useAdmin, useKey, useSave, when } from "./common";

function Attempt({p}:{p:AdminOrder["attempts"][number]}) {
  const [refund,setRefund] = useState(false);
  const save = useSave(()=>setRefund(false));
  const key = useKey();
  return <section className={box}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <b>#{p.id} · {p.method} · {currency(p.total??"0")}</b><Badge status={p.status}/>
    </div>
    <p className={muted+" my-2 wrap-anywhere"}>{when(p.at,true)} · {p.external}</p>
    {p.reason && <Badge status={p.reason}/>}
    <div className="mt-2 flex flex-wrap gap-2">
      <Button variant="outline" disabled={save.isPending} onClick={()=>save.mutate({path:"payments/"+p.id+"/reconcile",body:{}})}><RefreshCw/>Cek gateway</Button>
      {["PAID","PARTIALLY_REFUNDED"].includes(p.status) && BigInt(p.remaining)>0 && <Button variant="outline" onClick={()=>setRefund(!refund)}>Refund</Button>}
    </div>
    {refund && <form className="mt-3 grid gap-3" onSubmit={e=>{
      e.preventDefault();
      const fields = Object.fromEntries(new FormData(e.currentTarget));
      if (BigInt(String(fields.amount))>BigInt(p.remaining)) return;
      if (window.confirm("Ajukan refund "+currency(String(fields.amount))+" untuk pembayaran #"+p.id+"?"))
        save.mutate({path:"refunds",body:{...fields,paymentId:p.id,idempotencyKey:key}});
    }}>
      <label className="grid gap-1">Jumlah IDR · maksimal {currency(p.remaining)}
        <input name="amount" className={input} inputMode="numeric" required pattern="[1-9][0-9]*" defaultValue={p.remaining}
          onInput={e=>{ const v=e.currentTarget.value; e.currentTarget.setCustomValidity(/^\d+$/.test(v) && BigInt(v)>BigInt(p.remaining) ? "Melebihi sisa pembayaran" : ""); }} />
      </label>
      <input name="reason" required className={input} placeholder="Alasan refund" aria-label="Alasan refund" minLength={3} maxLength={300}/>
      <Button type="submit" disabled={save.isPending}>Ajukan refund</Button>
    </form>}
    {save.error && <p role="alert">{save.error.message}</p>}
  </section>;
}
function OrderDetail({id,close}:{id:number;close:()=>void}) {
  const {data:d,error} = useAdmin<AdminOrder>("orders/"+id);
  return <Modal title="Detail pesanan" close={close}>
    {!d?<State error={error}/>:<div className="grid gap-3">
      <p className="wrap-anywhere font-mono text-xs">{d.order.invoice}<br/>{d.order.email}</p>
      <div><Badge status={d.order.status}/> <Badge status={d.order.payment}/></div>
      {d.lines.map(l=><div key={l.id} className="border-t border-(--border) pt-3">
        <div className="flex flex-wrap justify-between gap-2"><b>{l.name} × {l.qty}</b><Badge status={l.status}/></div>
        <p className={muted+" mt-1"}>{l.provider} · {l.sku} · {l.actual?"Modal":"Estimasi"} {currency(l.actual??l.estimated)}</p>
        {l.reason && <p className="mt-2 text-amber-800">{l.reason}</p>}
      </div>)}
      <div><Row label="Subtotal" value={currency(d.order.subtotal)}/><Row label="Diskon" value={currency(d.order.discount)}/>
        <Row label="Biaya pelanggan" value={currency(d.order.customerFee)}/><Row label="Tagihan" value={currency(d.order.total)} bold/></div>
      {d.attempts.map(p=><Attempt key={p.id+":"+p.remaining} p={p}/>)}
      {d.credits.map(c=><div key={c.id} className="wrap-anywhere">Refund #{c.id} · {currency(c.amount)} <Badge status={c.status}/><p>{c.reason}</p></div>)}
      <h3 className="font-semibold">Riwayat</h3>
      {d.history.map((h,i)=><div key={i} className="flex justify-between"><Badge status={h.status}/>{when(h.at,true)}</div>)}
    </div>}
  </Modal>;
}
export function Orders({recent=false,review=false}:{recent?:boolean;review?:boolean}) {
  const [offset,go] = useState(0);
  const [filter,change] = useState(review?"MANUAL_REVIEW":"");
  const [term,search] = useState("");
  const [q,setQuery] = useState("");
  const [id,open] = useState<number>();
  const {data,error} = useAdmin<AdminOrders>("orders?offset="+offset+"&q="+encodeURIComponent(q)+(filter?"&status="+filter:""));
  return <section className={box}>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className={heading}>{recent?"Pesanan terbaru":"Semua pesanan"}</h2>
      {!recent && <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();go(0);setQuery(term);}}>
        <select aria-label="Status pesanan" className={input} value={filter} onChange={e=>{go(0);change(e.target.value);}}>
          <option value="">Semua status</option>
          {Object.entries({WAITING_PAYMENT:"Menunggu bayar",PROCESSING:"Diproses",PARTIALLY_COMPLETED:"Sebagian selesai",
            MANUAL_REVIEW:"Perlu tinjauan",COMPLETED:"Selesai",REFUNDED:"Refund",FAILED:"Gagal",CANCELLED:"Dibatalkan",EXPIRED:"Kedaluwarsa"}).map(([k,v])=><option value={k} key={k}>{v}</option>)}
        </select>
        <input className={input} aria-label="Invoice atau email" placeholder="Invoice atau email" value={term} onChange={e=>search(e.target.value)}/>
        <Button type="submit">Cari</Button>
      </form>}
    </div>
    {!data?<State error={error}/>:<>
      {data.rows.length ? <div className="overflow-x-auto">
        <table className={table}><thead><tr><th>Invoice / pelanggan</th><th>Produk</th><th>Pembayaran</th><th>Pesanan</th><th>Total</th><th></th></tr></thead>
          <tbody>{data.rows.slice(0,recent?5:15).map(row=><tr key={row.id} className="hover:bg-(--muted)">
            <td><button className="cursor-pointer font-mono text-xs font-semibold text-(--primary)" title={row.invoice} onClick={()=>open(row.id)}>{row.invoice.slice(0,11)}…</button>
              <p className={muted}>{row.email}</p></td>
            <td><p className="max-w-44 truncate" title={row.products}>{row.products}</p><p className={muted}>{when(row.at,true)}</p></td>
            <td><Badge status={row.doublePaid?"DUPLICATE_PAYMENT":row.payment}/></td><td><Badge status={row.status}/></td>
            <td className="font-medium tabular-nums">{currency(row.total)}</td>
            <td><Button variant="ghost" size="icon-sm" aria-label={"Buka "+row.invoice} onClick={()=>open(row.id)}><ChevronRight/></Button></td></tr>)}</tbody>
        </table></div>:<p className={muted}>Tidak ada pesanan.</p>}
      {!recent && <PageButtons offset={offset} more={data.more} go={go}/>}
    </>}
    {id && <OrderDetail id={id} close={()=>open(undefined)}/>}
  </section>;
}

type Product = AdminStock["rows"][number];
function Price({v,close}:{v:Product;close:()=>void}) {
  const save = useSave(close);
  return <Modal title={v.name} close={close}>
    <form className="grid gap-4" onSubmit={e=>{
      e.preventDefault();
      const values = new FormData(e.currentTarget);
      save.mutate({path:"inventory/"+v.id,method:"PATCH",body:{active:values.has("active"),...(values.has("price") && {price:values.get("price")})}});
    }}>
      {v.pricing==="FIXED"?<label className="grid gap-2">Harga jual IDR
        <input className={input} required name="price" pattern="[1-9][0-9]*" defaultValue={v.price??""}/></label>:<p>Harga otomatis mengikuti aturan markup.</p>}
      {v.source && <Row label="Estimasi modal per unit" value={currency(v.source.cost)}/>}
      <label><input type="checkbox" name="active" defaultChecked={v.active}/> Varian aktif</label>
      <p className={muted}>Berlaku untuk checkout berikutnya. Etalase contoh masih menggunakan katalog statis.</p>
      <Button type="submit" disabled={save.isPending}>Simpan perubahan</Button>
    </form>
  </Modal>;
}
export function Stock() {
  const [offset,go] = useState(0);
  const [term,search] = useState("");
  const [edit,set] = useState<Product>();
  const {data,error} = useAdmin<AdminStock>("inventory?offset="+offset+"&q="+encodeURIComponent(term));
  return <section className={box}>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div><h2 className={heading}>Harga dan stok</h2><p className={muted}>Margin per unit sebelum voucher dan biaya gateway.</p></div>
      <form className="flex gap-2" onSubmit={e=>{ e.preventDefault();go(0);search(String(new FormData(e.currentTarget).get("word"))); }}>
        <input className={input+" w-40"} name="word" placeholder="Nama atau SKU" aria-label="Nama atau SKU"/><Button type="submit">Cari</Button>
      </form>
    </div>
    {!data?<State error={error}/>:<>
      <div className="overflow-x-auto"><table className={table}>
        <thead><tr><th>Produk / SKU</th><th>Stok</th><th>Modal</th><th>Harga</th><th>Margin</th><th></th></tr></thead>
        <tbody>{data.rows.map(v=><tr key={v.id}>
          <td>{v.name}<p className={muted}>{v.sku} · {v.variant}</p></td>
          <td>{!v.active?"Nonaktif":!v.source?"Tidak tersedia":v.source.stock??"Sesuai permintaan"}</td>
          <td>{v.source?currency(v.source.cost):"—"}</td>
          <td>{v.source||v.price?currency(v.source?.price??v.price!):"—"}</td>
          <td className={v.source?.estimated.startsWith("-")?"font-semibold text-red-700":"text-emerald-800"}>{v.source?currency(v.source.estimated):"—"}</td>
          <td><Button variant="outline" size="sm" onClick={()=>set(v)}><Pencil/>Edit</Button></td></tr>)}</tbody>
      </table></div>
      {!data.rows.length && <p className="mt-3">Produk tidak ditemukan.</p>}
      <PageButtons offset={offset} go={go} more={data.more}/>
    </>}
    {edit && <Price v={edit} close={()=>set(undefined)}/>}
  </section>;
}

function Method({item,close}:{item:AdminMethods[number];close:()=>void}) {
  const save = useSave(close);
  return <Modal title={item.name} close={close}><form className="grid gap-4 [&_label]:grid [&_label]:gap-1" onSubmit={e=>{
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    save.mutate({path:"payment-methods/"+item.id,method:"PATCH",body:{...Object.fromEntries(data),isActive:data.has("isActive"),
      expirationMinutes:Number(data.get("expirationMinutes")),sortOrder:Number(data.get("sortOrder"))}});
  }}>
    <label>Skema biaya<select className={input} name="feeType" defaultValue={item.feeType}>
      <option value="FIXED">Tetap</option><option value="PERCENTAGE">Persentase</option><option value="FIXED_AND_PERCENTAGE">Kombinasi</option>
    </select></label>
    <label>Penanggung<select className={input} name="feeBearer" defaultValue={item.feeBearer}>
      <option value="CUSTOMER">Pelanggan</option><option value="MERCHANT">Penjual</option><option value="SHARED">Berbagi</option>
    </select></label>
    <div className="grid grid-cols-2 gap-3">{([["feeFlat","Biaya tetap"],["feePercentage","Persentase"],["minimumAmount","Minimum"],
      ["maximumAmount","Maksimum"],["expirationMinutes","Durasi (menit)"],["sortOrder","Urutan"]] as const).map(([key,title])=>
      <label key={key}>{title}<input className={input+" w-full"} name={key} required defaultValue={item[key]}/></label>)}</div>
    <div><input type="checkbox" aria-label="Aktif" name="isActive" defaultChecked={item.isActive}/> Metode aktif</div>
    <Button type="submit" disabled={save.isPending}>Simpan metode</Button>
  </form></Modal>;
}
export function Methods() {
  const {data,error} = useAdmin<AdminMethods>("payment-methods?limit=100");
  const [edit,set] = useState<AdminMethods[number]>();
  if (!data) return <State error={error}/>;
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{data.map(m=>
    <button key={m.id} onClick={()=>set(m)} className={box+" cursor-pointer text-left hover:border-(--primary)"}>
      <span className="mb-2 flex items-center justify-between font-semibold">{m.name}<Pencil className="size-4"/></span>
      <span className="block">{m.isActive?"Aktif":"Nonaktif"} · {m.expirationMinutes} menit</span>
      <span className={muted}>{[m.feeType!=="PERCENTAGE" && currency(m.feeFlat), m.feeType!=="FIXED" && m.feePercentage.replace(/\.?0+$/,"")+"%"].filter(Boolean).join(" + ")} · {m.feeBearer}</span>
    </button>)}{edit && <Method item={edit} close={()=>set(undefined)}/>}</div>;
}
