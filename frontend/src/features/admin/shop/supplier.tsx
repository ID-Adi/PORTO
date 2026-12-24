import { useState } from "react";
import type { ShopAdminData } from "@porto/api";
import { RefreshCw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Bar, box, Check, compact, currency, explain, Field, Filter, heading, input, link, Modal, muted, PageButtons, percent, query, request, Row, Search, Section, State, Submit, Table, useAdmin, useCan, useSave, useUrl, values, Views, when } from "./common";
import { PriceRule, ruleOf } from "./products";

type Item = ShopAdminData["suppliers"]["suppliers"][number];
type Supply = ShopAdminData["supplies"]["rows"][number];
type Reading = ShopAdminData["balances"]["rows"][number];

function Resolve({r,close}:{r:Reading;close:()=>void}) {
  const save = useSave(close,"Selisih diselesaikan");
  return <Modal title="Selesaikan selisih saldo" close={close}><Row label="Saldo aktual" value={compact(r.actual)+" USDT"}/><Row label="Saldo buku" value={compact(r.book)+" USDT"}/><Row label="Selisih" value={compact(r.difference)+" USDT"} bold/>
    {Number(r.pendingUsdt)>0 && <p className="mt-2 text-amber-900">Ada pembelian {compact(r.pendingUsdt)} USDT yang hasilnya belum pasti. Selesaikan dulu sebelum mengoreksi buku.</p>}
    <form className="mt-3 grid gap-4" onSubmit={e=>{ e.preventDefault(); const {action,note} = values(e.currentTarget); save.mutate({path:`balances/${r.id}/resolve`,body:{action,note}}); }}>
      <Field label="Tindakan"><select name="action" className={input}><option value="EXPLAIN">Catat penjelasan, buku tidak berubah</option><option value="ADJUST">Koreksi buku sebesar selisih lewat jurnal</option></select></Field>
      <Field label="Penjelasan"><input name="note" className={input} required minLength={5} maxLength={200}/></Field><Submit save={save}>Simpan</Submit></form></Modal>;
}
function History({p,close}:{p:Item;close:()=>void}) {
  const [offset,go] = useState(0), [edit,set] = useState<Reading>();
  const can = useCan();
  const {data,error} = useAdmin<ShopAdminData["balances"]>(`suppliers/${p.id}/balances?offset=${offset}`);
  return <><Modal title={"Riwayat saldo "+p.name} close={close} wide>{!data?<State error={error}/>:<><Table label="Riwayat saldo" head={["Dicek","Aktual","Buku","Selisih","Status",""]} empty="Saldo belum pernah dicek.">{data.rows.map(r=><tr key={r.id}><td>{when(r.checkedAt,true)}</td>
    <td>{r.actual===null?"Gagal dibaca":compact(r.actual)}</td><td>{compact(r.book)}</td><td>{compact(r.difference)}</td><td><Badge status={r.resolution}/>{(r.note ?? r.errorCode) && <p className={muted}>{r.note ?? explain(r.errorCode!)}</p>}</td>
    <td>{r.resolution==="OPEN" && can("shop.finance.post") && <Button size="sm" variant="outline" onClick={()=>set(r)}>Selesaikan</Button>}</td></tr>)}</Table><PageButtons offset={offset} more={data.more} go={go}/></>}</Modal>
    {edit && <Resolve r={edit} close={()=>set(undefined)}/>}</>;
}
function Card({p}:{p:Item}) {
  const [history,show] = useState(false), [accept,setAccept] = useState(false);
  const balance = useSave(undefined,"Saldo dibaca"), sync = useSave(()=>setAccept(false),"Katalog tersinkron"), toggle = useSave();
  const ready = p.configured && p.active, busy = balance.isPending || sync.isPending || toggle.isPending;
  const failed = p.logs[0]?.status==="FAILED";
  return <section className={box+" grid gap-4"}><header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className={heading}>{p.name}</h2><p className={muted}>{p.active?"Aktif":"Nonaktif"} · {p.configured?"Terkonfigurasi":"Kunci belum ada di backend"} · Koneksi terakhir {p.lastConnectedAt?when(p.lastConnectedAt,true):"belum pernah"}</p></div>
    {p.code==="prodseller" && <Button variant="outline" disabled={busy || (!p.active && !p.configured)} onClick={()=>toggle.mutate({path:"prodseller/configure",body:{active:!p.active}})}>{p.active?"Nonaktifkan":"Aktifkan akses baca"}</Button>}</header>
    {!ready && <p className="rounded-lg bg-(--muted) p-3">{p.configured?"Aktifkan akses untuk memeriksa koneksi.":"Atur PRODSELLER_API_KEY di backend, lalu mulai ulang backend."}</p>}
    {p.circuitOpen && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900">Permintaan dihentikan sementara setelah galat beruntun. Akan dicoba lagi otomatis.</p>}
    {p.lastError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900">Galat terakhir: {explain(p.lastError)}. Angka di bawah berasal dari pembacaan berhasil sebelumnya.</p>}
    <div className="grid gap-4 md:grid-cols-2"><div><h3 className="font-medium">Saldo aktual</h3><div className="mt-1 text-2xl font-semibold tabular-nums">{p.balance?compact(p.balance.actual)+" USDT":"Belum diketahui"}</div>
      <p className={muted}>{p.balance?<>{p.balance.idr?"≈ "+currency(p.balance.idr)+" · ":""}dibaca {when(p.balance.checkedAt,true)}</>:"Tekan Cek saldo"}</p>
      <div className="mt-2"><Row label="Saldo buku" value={compact(p.book.usdt)+" USDT"}/><Row label="Nilai buku" value={currency(p.book.idr)}/>{p.balance && <Row label="Selisih" value={<>{compact(p.balance.difference)} USDT <Badge status={p.balance.resolution}/></>}/>}{p.balance && Number(p.balance.pending)>0 && <Row label="Pembelian belum pasti" value={compact(p.balance.pending)+" USDT"}/>}</div>
      <div className="mt-2 flex flex-wrap gap-2"><Button variant="outline" disabled={busy || !ready} onClick={()=>balance.mutate({path:`suppliers/${p.code}/balance`,body:{}})}><Wallet/>{balance.isPending?"Memeriksa…":"Cek saldo"}</Button><Button variant="ghost" onClick={()=>show(true)}>Riwayat</Button></div></div>
      <div><h3 className="font-medium">Katalog</h3><div className="mt-1 text-2xl font-semibold tabular-nums">{p.total}</div><p className={muted}>produk · sinkron {p.lastSyncAt?when(p.lastSyncAt,true):"belum pernah"}</p>
        <div className="mt-2"><Row label="Tersedia" value={p.available}/><Row label="Habis" value={p.soldOut}/><Row label="Hilang dari supplier" value={p.missing}/></div>
        {failed && <Check label="Terima bila lebih dari separuh produk hilang" checked={accept} onChange={e=>setAccept(e.target.checked)}/>}
        <Button className="mt-2" disabled={busy || !ready} onClick={()=>sync.mutate({path:`suppliers/${p.code}/sync`,body:{trigger:failed?"RETRY":"MANUAL",confirmMissing:accept}})}><RefreshCw className={sync.isPending?"animate-spin":""}/>{sync.isPending?"Menyinkronkan…":failed?"Ulangi sinkronisasi":"Sinkronkan katalog"}</Button></div></div>
    <details><summary className="cursor-pointer font-medium">Log sinkronisasi</summary><div className="mt-2"><Table label="Log sinkronisasi" head={["Mulai","Pemicu","Status","Total","Baru","Harga berubah","Hilang","Durasi"]} empty="Belum ada sinkronisasi.">{p.logs.map(l=><tr key={l.id}><td>{when(l.startedAt,true)}</td><td>{{MANUAL:"Manual",SCHEDULE:"Terjadwal",RETRY:"Ulang"}[l.trigger] ?? l.trigger}</td>
      <td><Badge status={l.status}/>{l.error && <p className={muted}>{explain(l.error)}</p>}</td><td>{l.total}</td><td>{l.created}</td><td>{l.priceChanges}</td><td>{l.missing}</td><td>{l.durationMs===null?"—":l.durationMs+" ms"}</td></tr>)}</Table></div></details>
    {history && <History p={p} close={()=>show(false)}/>}</section>;
}
/** Baris ProdSeller baru dibuat oleh aktivasi pertama, jadi tombolnya harus ada sebelum kartunya. */
function Activate() {
  const {data,error} = useAdmin<{configured:boolean}>("prodseller");
  const save = useSave(undefined,"ProdSeller aktif");
  if (!data) return <State error={error}/>;
  return <section className={box+" flex flex-wrap items-center justify-between gap-3"}><div><h2 className={heading}>ProdSeller</h2><p className={muted}>{data.configured?"Kunci tersedia. Aktifkan akses untuk membaca saldo dan katalog.":"Atur PRODSELLER_API_KEY di backend, lalu mulai ulang backend."}</p></div>
    <Button disabled={!data.configured || save.isPending} onClick={()=>save.mutate({path:"prodseller/configure",body:{active:true}})}>Aktifkan akses baca</Button></section>;
}
function Overview() {
  const {data,error} = useAdmin<ShopAdminData["suppliers"]>("suppliers");
  if (!data) return <State error={error}/>;
  return <div className="grid gap-4"><p className={muted}>Pembelian nyata ke ProdSeller tetap mati. Halaman ini hanya membaca saldo dan katalog.</p>{data.suppliers.map(p=><Card key={p.id} p={p}/>)}{!data.suppliers.some(p=>p.code==="prodseller") && <Activate/>}</div>;
}

function SupplyDetail({id,close}:{id:number;close:()=>void}) {
  const url = useUrl();
  const {data:s,error} = useAdmin<ShopAdminData["supply"]>("supplies/"+id);
  return <Modal title={s?.name ?? "Produk supplier"} close={close}>{!s?<State error={error}/>:<div className="grid gap-4"><p className="whitespace-pre-line">{s.description || "Tidak ada deskripsi."}</p>
    <div><Row label="Supplier" value={s.supplier}/><Row label="ID" value={s.externalProductId}/><Row label="Harga" value={`${compact(s.price)} ${s.currency}`}/>{s.publicPrice && <Row label="Harga publik supplier" value={compact(s.publicPrice)+" "+s.currency}/>}<Row label="Stok" value={!s.inStock?"Habis":s.stock ?? "Tidak dinyatakan"}/>
      <Row label="Pengiriman" value={{INSTANT:"Instan",EMAIL:"Aktivasi email",CUSTOM:"Manual supplier"}[s.deliveryType] ?? s.deliveryType}/><Row label="Sinkron terakhir" value={s.lastSyncAt?when(s.lastSyncAt,true):"—"}/>{s.missingSince && <Row label="Hilang sejak" value={when(s.missingSince,true)}/>}</div>
    <h3 className="font-semibold">Terhubung ke</h3>{s.mappings.length?s.mappings.map(m=><button key={m.linkId} className={link} onClick={()=>url.set({tab:"produk",product:m.productId},{reset:true})}>{m.product} · {m.variant} ({m.sku})</button>):<p className={muted}>Belum diimpor.</p>}
    <h3 className="font-semibold">Riwayat harga</h3><Table label="Riwayat harga" head={["Waktu","Sebelum","Sesudah"]} empty="Harga belum pernah berubah.">{s.history.map((h,i)=><tr key={i}><td>{when(h.at,true)}</td><td>{compact(h.previous)}</td><td>{compact(h.price)}</td></tr>)}</Table></div>}</Modal>;
}

type Preview = ShopAdminData["preview"];
function Import({items,close,remove}:{items:Supply[];close:()=>void;remove:(ids:number[])=>void}) {
  const can = useCan();
  const categories = useAdmin<ShopAdminData["categories"]>("categories");
  const [target,setTarget] = useState("NEW"), [category,setCategory] = useState(""), [term,search] = useState("");
  const products = useAdmin<ShopAdminData["products"]>(target==="EXISTING"?"products"+query({q:term}):null);
  const [preview,setPreview] = useState<Preview>(), [error,fail] = useState(""), [busy,wait] = useState(false);
  const save = useSave<ShopAdminData["imported"]>(undefined,"");
  const rows = (form: HTMLFormElement) => { const d = values(form); return items.map(s=>({ providerProductId:s.id, rule:ruleOf(d), publish:"publish" in d, variant:{name:d["variant-"+s.id]},
    target: target==="EXISTING" ? {type:"EXISTING",productId:Number(d.productId)} : {type:"NEW",name:d["name-"+s.id],category:category==="new"?{name:d.newCategory}:{id:Number(category)}} })); };
  const result = save.data;
  if (result) return <Modal title="Hasil impor" close={close} wide><Table label="Hasil impor" head={["Produk supplier","Hasil","Keterangan"]} empty="Tidak ada baris.">{result.map(r=><tr key={r.providerProductId}><td>{items.find(i=>i.id===r.providerProductId)?.name ?? "#"+r.providerProductId}</td>
    <td>{r.status==="CREATED"?"Berhasil":r.status==="EXISTS"?"Sudah pernah diimpor":"Gagal"}</td><td>{r.error?explain(r.error):r.status==="EXISTS"?"Data toko tidak diubah":"—"}</td></tr>)}</Table>
    <Button className="mt-4" onClick={()=>{ remove(result.filter(r=>r.status!=="FAILED").map(r=>r.providerProductId)); close(); }}>Selesai</Button></Modal>;
  return <Modal title={`Impor ${items.length} produk`} close={close} wide><form className="grid gap-4" onChange={()=>setPreview(undefined)} onSubmit={async e=>{
    e.preventDefault(); fail("");
    const body = { rows:rows(e.currentTarget) };
    if (preview) { save.mutate({path:"import",body}); return; }
    wait(true);
    try { setPreview(await request<Preview>("import/preview",body)); } catch (err) { fail((err as Error).message); } finally { wait(false); }
  }}>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Simpan sebagai"><select className={input} value={target} onChange={e=>setTarget(e.target.value)}><option value="NEW">Produk baru masing-masing</option><option value="EXISTING">Varian di produk yang sudah ada</option></select></Field>
      {target==="NEW"?<Field label="Kategori"><select className={input} required value={category} onChange={e=>setCategory(e.target.value)}><option value="" disabled>Pilih kategori</option>{categories.data?.filter(c=>!c.archivedAt).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}<option value="new">Buat kategori baru…</option></select></Field>
        :<Field label="Cari produk toko"><input className={input} value={term} onChange={e=>search(e.target.value)} maxLength={120}/></Field>}
      {target==="NEW" && category==="new" && <Field label="Nama kategori baru"><input name="newCategory" className={input} required maxLength={100}/></Field>}
      {target==="EXISTING" && <Field label="Produk tujuan"><select name="productId" className={input} required defaultValue=""><option value="" disabled>Pilih produk</option>{products.data?.rows.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}</div>
    <PriceRule/>
    <div className="grid max-h-60 gap-2 overflow-y-auto">{items.map(s=><fieldset key={s.id} className="grid grid-cols-2 gap-2 border-t border-(--border) pt-2"><legend className={muted}>{s.name} · {compact(s.price)} {s.currency}</legend>
      {target==="NEW" && <input name={"name-"+s.id} aria-label={"Nama produk "+s.name} required maxLength={200} defaultValue={s.name} className={input}/>}<input name={"variant-"+s.id} aria-label={"Nama varian "+s.name} required maxLength={200} defaultValue={target==="NEW"?"Standar":s.name} className={input}/></fieldset>)}</div>
    <Check name="publish" label="Langsung tayangkan. Tanpa ini semua masuk sebagai draf."/>
    {preview && <Table label="Pratinjau harga" head={["Produk","Supplier","Modal","Harga jual","Biaya","Laba","Margin","Batas laba"]} empty="Tidak ada baris.">{preview.map(r=><tr key={r.providerProductId}><td className="max-w-48 truncate">{"name" in r?r.name:"#"+r.providerProductId}</td><td>{"supplierPrice" in r?compact(r.supplierPrice)+" USDT":"—"}</td>
      {"unitPrice" in r?<><td>{currency(r.unitCost)}</td><td className="font-medium">{currency(r.unitPrice)}</td><td>{currency(r.fee)}</td><td>{currency(r.netProfit)}</td><td>{percent(r.netMargin)}</td><td>{{OK:"Lolos",LOW:"Di bawah batas",LOSS:"Rugi"}[r.protection]}</td></>:<td colSpan={6} className="text-rose-700">{explain("error" in r?String(r.error):"FAILED")}</td>}</tr>)}</Table>}
    {(error || save.error) && <p role="alert" className="text-rose-700">{error || save.error?.message}</p>}
    <Button type="submit" disabled={busy || save.isPending || !can("shop.product.manage")}>{busy?"Menghitung…":save.isPending?"Mengimpor…":preview?`Impor ${items.length} produk`:"Hitung pratinjau"}</Button></form></Modal>;
}

function Catalog() {
  const url = useUrl();
  const offset = url.number("offset"), id = url.number("id");
  const [sort,dir] = (url.get("sort") || "name-asc").split("-");
  const suppliers = useAdmin<ShopAdminData["suppliers"]>("suppliers");
  const {data,error} = useAdmin<ShopAdminData["supplies"]>("supplies"+query({q:url.get("q"),supplier:url.get("supplier"),stock:url.get("stock"),imported:url.get("imported"),activation:url.get("activation"),state:url.get("state"),sort,dir,offset}));
  // Pilihan disimpan per ID agar tetap ada saat pindah halaman atau mengganti filter.
  const [chosen,choose] = useState(()=>new Map<number,Supply>()), [importing,start] = useState(false);
  const pick = (rows: Supply[], on: boolean) => choose(now=>{ const next = new Map(now); for (const s of rows) if (on) { if (next.size<100 || next.has(s.id)) next.set(s.id,s); } else next.delete(s.id); return next; });
  const selectable = data?.rows.filter(s=>!s.imported) ?? [];
  const all = selectable.length>0 && selectable.every(s=>chosen.has(s.id));
  return <Section title="Katalog supplier" note={data?data.total+" produk sesuai filter":undefined} action={chosen.size>0 && <><span className="self-center" aria-live="polite">{chosen.size} dipilih{chosen.size===100 && " (batas)"}</span><Button variant="ghost" onClick={()=>choose(new Map())}>Kosongkan</Button><Button onClick={()=>start(true)}>Impor pilihan</Button></>}>
    <div className="mb-2 flex [&>form]:max-w-none"><Search placeholder="Nama atau ID supplier"/></div>
    <div className="[&_select]:flex-1"><Bar>{(suppliers.data?.suppliers.length ?? 0)>1 && <Filter name="supplier" label="Semua supplier" options={suppliers.data!.suppliers.map(s=>[s.code,s.name])}/>}<Filter name="stock" label="Semua stok" options={[["available","Tersedia"],["sold-out","Habis"],["unknown","Stok tidak dinyatakan"]]}/>
      <Filter name="imported" label="Semua impor" options={[["no","Belum diimpor"],["yes","Sudah diimpor"]]}/><Filter name="activation" label="Semua aktivasi" options={[["email","Perlu email"],["none","Tanpa email"]]}/><Filter name="state" label="Masih ada" options={[["missing","Hilang dari supplier"]]}/>
      <Filter name="sort" label="Nama A–Z" options={[["name-desc","Nama Z–A"],["price-asc","Termurah"],["price-desc","Termahal"],["stock-desc","Stok terbanyak"],["sync-desc","Terbaru disinkron"]]}/></Bar></div>
    {!data?<State error={error}/>:<>{selectable.length>0 && <Check label="Pilih semua di halaman ini" checked={all} onChange={e=>pick(selectable,e.target.checked)}/>}
      <Table label="Katalog supplier" head={["","Produk","Harga","Stok","Pengiriman","Sinkron"]} empty="Tidak ada produk yang cocok.">{data.rows.map(s=><tr key={s.id}><td><input type="checkbox" className="size-4 accent-(--primary)" aria-label={"Pilih "+s.name} disabled={s.imported} checked={chosen.has(s.id)} onChange={e=>pick([s],e.target.checked)}/></td>
        <td><button className={link+" max-w-72 truncate"} onClick={()=>url.set({id:s.id})}>{s.name}</button><p className={muted}>{s.supplier} · {s.externalId}{s.imported && " · sudah diimpor"}</p></td><td>{compact(s.price)} {s.currency}</td><td>{!s.inStock?"Habis":s.stock ?? "Tidak dinyatakan"}</td>
        <td>{{INSTANT:"Instan",EMAIL:"Email",CUSTOM:"Manual"}[s.delivery] ?? s.delivery}{s.activation && <p className={muted}>Perlu aktivasi email</p>}</td><td>{s.lastSyncAt?when(s.lastSyncAt,true):"—"}</td></tr>)}</Table><PageButtons offset={offset} more={offset+25<data.total} go={n=>url.set({offset:n})}/></>}
    {importing && chosen.size>0 && <Import items={[...chosen.values()]} close={()=>start(false)} remove={ids=>choose(now=>new Map([...now].filter(([k])=>!ids.includes(k))))}/>}
    {id>0 && <SupplyDetail key={id} id={id} close={()=>url.set({id:""})}/>}</Section>;
}
export function Supplier() {
  const view = useUrl().get("view"), can = useCan();
  return <><Views options={[["","Koneksi dan saldo"],...(can("shop.product.manage")?[["katalog","Katalog dan impor"]] as const:[])]}/>{view==="katalog"?<Catalog/>:<Overview/>}</>;
}
