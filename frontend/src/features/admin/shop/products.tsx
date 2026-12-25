import { useState } from "react";
import type { ShopAdminData } from "@porto/api";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { area, Badge, Bar, box, Check, compact, currency, explain, Field, filled, Filter, input, labels, link, Modal, muted, PageButtons, percent, query, Row, Search, Section, State, Submit, Table, useAdmin, useCan, useSave, useUrl, values, Views, when } from "./common";

type Detail = ShopAdminData["product"];
type Variant = Detail["variants"][number];
type Category = ShopAdminData["categories"][number];
export type Rule = { pricingType:"FIXED"|"PERCENTAGE"|"NOMINAL"|"TARGET_MARGIN"; markupValue:string; sellingPrice:string|null };

const rules = [["PERCENTAGE","Markup persen"],["NOMINAL","Markup rupiah"],["TARGET_MARGIN","Target margin bersih"],["FIXED","Harga tetap"]] as const;
/** Satu isian harga untuk impor, varian dan simulator. */
export function PriceRule({initial}:{initial?:Rule}) {
  const [type,choose] = useState<Rule["pricingType"]>(initial?.pricingType ?? "PERCENTAGE");
  return <div className="grid grid-cols-2 gap-3"><Field label="Cara menghitung harga"><select name="pricingType" className={input} value={type} onChange={e=>choose(e.target.value as Rule["pricingType"])}>{rules.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></Field>
    {type==="FIXED"?<Field key="fixed" label="Harga jual IDR"><input name="sellingPrice" className={input} inputMode="numeric" required pattern="[1-9][0-9]*" defaultValue={initial?.sellingPrice ?? ""}/></Field>
      :<Field key={type} label={type==="NOMINAL"?"Markup IDR":type==="PERCENTAGE"?"Markup %":"Margin %"}><input name="markupValue" className={input} inputMode="decimal" required pattern={type==="NOMINAL"?"[0-9]+":"[0-9]+([.][0-9]+)?"}
        defaultValue={initial?.pricingType===type?compact(initial.markupValue).replace(",","."):type==="NOMINAL"?"10000":"30"}/></Field>}</div>;
}
export function ruleOf(data: Record<string,string>): Rule {
  const pricingType = data.pricingType as Rule["pricingType"];
  return { pricingType, markupValue:data.markupValue ?? "0", sellingPrice:pricingType==="FIXED"?data.sellingPrice:null };
}
const omit = (data: Record<string,string>, keys: string[]) => Object.fromEntries(Object.entries(data).filter(([k])=>!keys.includes(k)));
const lines = (v: string) => v.split(/[\n,]/).map(s=>s.trim()).filter(Boolean);

function ProductForm({p,done}:{p?:Detail;done:(id:number)=>void}) {
  const categories = useAdmin<Category[]>("categories");
  const save = useSave<{id:number}>(r=>done(r.id));
  if (!categories.data) return <State error={categories.error}/>;
  const text = (name: keyof Detail, label: string, extra: React.ComponentProps<"input"> & {hint?:string} = {}) => { const {hint,...rest} = extra; return <Field label={label} hint={hint}><input name={name} className={input} defaultValue={String(p?.[name] ?? "")} {...rest}/></Field>; };
  const long = (name: keyof Detail, label: string, max: number) => <Field label={label}><textarea name={name} className={area} maxLength={max} defaultValue={String(p?.[name] ?? "")}/></Field>;
  return <form className="grid gap-4" onSubmit={e=>{
    e.preventDefault();
    const d = values(e.currentTarget);
    const optional = (v: string) => v || null;
    save.mutate({path:p?"products/"+p.id:"products",method:p?"PATCH":"POST",body:{ name:d.name, ...(d.slug && {slug:d.slug}), categoryId:Number(d.categoryId), shortDescription:optional(d.shortDescription), description:optional(d.description), thumbnail:optional(d.thumbnail),
      gallery:lines(d.gallery), tags:lines(d.tags), guide:optional(d.guide), termsAndConditions:optional(d.termsAndConditions), isFeatured:"isFeatured" in d, visibility:d.visibility, seoTitle:optional(d.seoTitle), seoDescription:optional(d.seoDescription),
      minimumMargin:optional(d.minimumMargin), minimumProfit:optional(d.minimumProfit) }});
  }}>
    <div className="grid gap-4 sm:grid-cols-2">
      {text("name","Nama",{required:true,maxLength:200})}{text("slug","Slug",{hint:"Kosongkan untuk dibuat dari nama",pattern:"[a-z0-9]+(-[a-z0-9]+)*",maxLength:120})}
      <Field label="Kategori"><select name="categoryId" className={input} required defaultValue={p?.categoryId ?? ""}><option value="" disabled>Pilih kategori</option>{categories.data.filter(c=>!c.archivedAt).map(c=><option key={c.id} value={c.id}>{c.name}{c.isActive?"":" (nonaktif)"}</option>)}</select></Field>
      <Field label="Visibilitas"><select name="visibility" className={input} defaultValue={p?.visibility ?? "PUBLIC"}><option value="PUBLIC">Tampil di katalog</option><option value="UNLISTED">Hanya lewat tautan</option></select></Field>
    </div>
    {text("shortDescription","Deskripsi pendek",{maxLength:300})}{long("description","Deskripsi lengkap",20000)}
    {text("thumbnail","Gambar utama",{hint:"URL https atau path /covers/ di toko"})}
    <Field label="Galeri" hint="Satu URL per baris, paling banyak 12"><textarea name="gallery" className={area} defaultValue={p?.gallery?.join("\n") ?? ""}/></Field>
    <Field label="Tag" hint="Pisahkan dengan koma"><input name="tags" className={input} defaultValue={p?.tags?.join(", ") ?? ""}/></Field>
    {long("guide","Cara memakai",10000)}{long("termsAndConditions","Syarat dan garansi",20000)}
    <div className="grid gap-4 sm:grid-cols-2">{text("seoTitle","Judul SEO",{maxLength:120})}{text("seoDescription","Deskripsi SEO",{maxLength:300})}
      {text("minimumMargin","Margin minimum %",{hint:"Kosong mengikuti kategori, lalu pengaturan toko",inputMode:"decimal"})}{text("minimumProfit","Laba minimum IDR",{hint:"Kosong mengikuti pengaturan toko",inputMode:"numeric",pattern:"[0-9]*"})}</div>
    <Check name="isFeatured" defaultChecked={p?.isFeatured} label="Produk unggulan"/><Submit save={save}>{p?"Simpan produk":"Buat draf"}</Submit>
  </form>;
}

function VariantForm({productId,v,close}:{productId:number;v?:Variant;close:()=>void}) {
  const save = useSave(close);
  const [q,search] = useState("");
  const supplies = useAdmin<ShopAdminData["supplies"]>(v?null:"supplies"+query({q,limit:50}));
  return <Modal title={v?"Ubah varian":"Tambah varian"} close={close}><form className="grid gap-4" onSubmit={e=>{
    e.preventDefault();
    const d = values(e.currentTarget);
    const body = { name:d.name, sku:d.sku, description:d.description||null, duration:d.duration||null, license:d.license||null, originalPrice:d.originalPrice||null, sortOrder:Number(d.sortOrder), isActive:"isActive" in d, rule:ruleOf(d) };
    save.mutate(v?{path:"variants/"+v.id,method:"PATCH",body}:{path:`products/${productId}/variants`,body:{...body,providerProductId:Number(d.providerProductId)}});
  }}>
    {!v && <><Field label="Cari produk supplier"><input className={input} value={q} onChange={e=>search(e.target.value)} placeholder="Nama atau ID" maxLength={120}/></Field>
      <Field label="Produk supplier"><select name="providerProductId" className={input} required defaultValue=""><option value="" disabled>Pilih sumber</option>{supplies.data?.rows.map(s=><option key={s.id} value={s.id}>{s.name} · {compact(s.price)} {s.currency}</option>)}</select></Field></>}
    <div className="grid grid-cols-2 gap-3"><Field label="Nama varian"><input name="name" className={input} required defaultValue={v?.name}/></Field><Field label="SKU"><input name="sku" className={input} required maxLength={80} defaultValue={v?.sku}/></Field>
      <Field label="Durasi"><input name="duration" className={input} maxLength={60} defaultValue={v?.duration ?? ""}/></Field><Field label="Lisensi"><input name="license" className={input} maxLength={120} defaultValue={v?.license ?? ""}/></Field>
      <Field label="Harga pembanding IDR"><input name="originalPrice" className={input} inputMode="numeric" pattern="[0-9]*" defaultValue={v?.originalPrice ?? ""}/></Field><Field label="Urutan"><input name="sortOrder" type="number" min={0} max={9999} className={input} required defaultValue={v?.sortOrder ?? 0}/></Field></div>
    <Field label="Keterangan"><textarea name="description" className={area} defaultValue={v?.description ?? ""}/></Field>
    <PriceRule initial={v && {pricingType:v.pricingType,markupValue:v.markupValue,sellingPrice:v.sellingPrice}}/>
    <Check name="isActive" defaultChecked={v?.isActive ?? true} label="Varian aktif"/><Submit save={save}>Simpan varian</Submit></form></Modal>;
}
function Override({v,close}:{v:Variant;close:()=>void}) {
  const save = useSave(close,"Pengecualian disimpan");
  return <Modal title={"Pengecualian batas laba · "+v.name} close={close}><form className="grid gap-4" onSubmit={e=>{ e.preventDefault(); const d = values(e.currentTarget); save.mutate({path:`variants/${v.id}/override`,body:{hours:Number(d.hours),reason:d.reason}}); }}>
    <p>Varian tetap dijual walaupun labanya di bawah batas. Berlaku sementara dan tercatat di audit.</p>
    <Field label="Berlaku berapa jam" hint="0 mengakhiri pengecualian sekarang"><input name="hours" type="number" min={0} max={720} required defaultValue={24} className={input}/></Field>
    <Field label="Alasan"><input name="reason" className={input} required minLength={5} maxLength={300}/></Field><Submit save={save}>Simpan pengecualian</Submit></form></Modal>;
}
function VariantCard({v,productId}:{v:Variant;productId:number}) {
  const can = useCan();
  const [mode,open] = useState<"edit"|"override">();
  const approve = useSave(undefined,"Modal baru disetujui");
  return <div className={box}><div className="flex flex-wrap items-start justify-between gap-2"><div><b>{v.name}</b>{!v.isActive && <span className={muted}> · nonaktif</span>}<p className={muted}>{[v.sku,v.duration,v.license].filter(Boolean).join(" · ")}</p></div>
    {can("shop.pricing.manage") && <div className="flex gap-1"><Button size="sm" variant="outline" onClick={()=>open("edit")}><Pencil/>Ubah</Button><Button size="sm" variant="ghost" onClick={()=>open("override")}>Pengecualian</Button></div>}</div>
    {v.selling?<div className="mt-2 grid gap-x-6 sm:grid-cols-2"><Row label="Harga jual" value={currency(v.selling.unitPrice)}/><Row label="Modal" value={currency(v.selling.unitCost)}/><Row label="Laba bersih" value={currency(v.selling.netProfit)}/><Row label="Margin bersih" value={`${percent(v.selling.netMargin)} · min ${percent(v.selling.minimumMargin)}`}/></div>
      :<p className="mt-2 text-amber-900">Tidak dijual. {explain(v.blocked ?? "")}</p>}
    {v.selling?.override && <p className="mt-1 text-amber-900">Dijual dengan pengecualian batas laba.</p>}
    <ul className="mt-2 grid gap-2">{v.sources.map(s=><li key={s.linkId} className="flex flex-wrap items-center justify-between gap-2 border-t border-(--border) pt-2"><span className="min-w-0">{s.supplier} · {s.name}<span className={muted+" block"}>{compact(s.price)} {s.currency} · stok {!s.inStock?"habis":s.stock ?? "tidak dinyatakan"}{s.approvedCost && s.approvedCost!==s.price?" · disetujui "+compact(s.approvedCost):""}</span></span>
      {can("shop.pricing.manage") && s.approvedCost && s.approvedCost!==s.price && <Button size="sm" variant="outline" disabled={approve.isPending} onClick={()=>approve.mutate({path:`links/${s.linkId}/approve-cost`,body:{}})}>Setujui modal {compact(s.price)}</Button>}</li>)}</ul>
    {mode==="edit" && <VariantForm productId={productId} v={v} close={()=>open(undefined)}/>}{mode==="override" && <Override v={v} close={()=>open(undefined)}/>}</div>;
}
function ProductPage({id}:{id:number}) {
  const url = useUrl(), can = useCan();
  const {data:p,error} = useAdmin<Detail>("products/"+id);
  const [adding,add] = useState(false);
  const change = useSave(undefined,"Status produk diperbarui");
  if (!p || p.id!==id) return <State error={error}/>;
  const act = (action: string) => change.mutate({path:`products/${id}/state`,body:{action}});
  return <div className="grid gap-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><button className={link} onClick={()=>url.set({product:""})}>← Semua produk</button><h2 className="mt-1 text-lg font-semibold">{p.name}</h2><p className={muted}>{p.category} · /products/{p.slug}</p></div>
    <div className="flex flex-wrap items-center gap-2"><Badge status={p.state}/>{p.state==="ARCHIVED"?<Button variant="outline" disabled={change.isPending} onClick={()=>act("RESTORE")}>Pulihkan</Button>:<>
      {p.isActive?<Button variant="outline" disabled={change.isPending} onClick={()=>act("UNPUBLISH")}>Sembunyikan</Button>:<Button disabled={change.isPending} onClick={()=>act("PUBLISH")}>Tayangkan</Button>}
      <Button variant="ghost" disabled={change.isPending} onClick={()=>window.confirm("Arsipkan "+p.name+"? Riwayat pesanan tetap ada.") && act("ARCHIVE")}>Arsipkan</Button></>}</div></div>
    {change.error && <p role="alert" className="text-rose-700">{change.error.message}</p>}
    <div className="grid items-start gap-4 lg:grid-cols-2"><Section title="Data produk">{p.state==="ARCHIVED"?<p>Pulihkan produk untuk mengubahnya.</p>:<ProductForm key={p.id} p={p} done={()=>{}}/>}</Section>
      <Section title="Varian dan harga" action={can("shop.pricing.manage") && p.state!=="ARCHIVED" && <Button size="sm" variant="outline" onClick={()=>add(true)}><Plus/>Varian</Button>}><div className="grid gap-3">{p.variants.length?p.variants.map(v=><VariantCard key={v.id} v={v} productId={id}/>):<p className={muted}>Belum ada varian. Produk belum bisa ditayangkan.</p>}</div></Section></div>
    {adding && <VariantForm productId={id} close={()=>add(false)}/>}</div>;
}
type Product = ShopAdminData["products"]["rows"][number];
const actions = [["PUBLISH","Tayangkan","ditayangkan"],["UNPUBLISH","Sembunyikan","disembunyikan"],["ARCHIVE","Arsipkan","diarsipkan"],["RESTORE","Pulihkan","dipulihkan"]] as const;
/** Produk yang gagal tetap tercentang beserta alasannya, supaya bisa diperbaiki lalu diulang. */
function Bulk({items,choose}:{items:Product[];choose:(rows:Product[])=>void}) {
  const [failed,report] = useState(()=>new Map<number,string>());
  const save = useSave<ShopAdminData["productStates"]>(undefined,"");
  const run = ([action,,done]: typeof actions[number], rows: Product[]) => {
    if (action==="ARCHIVE" && !window.confirm(`Arsipkan ${rows.length} produk? Riwayat pesanan tetap ada.`)) return;
    report(new Map());
    save.mutate({path:"products/state",body:{action,ids:rows.map(p=>p.id)}},{onSuccess:result=>{
      const errors = new Map(result.flatMap(r=>r.error?[[r.id,r.error] as const]:[]));
      const count = result.length-errors.size;
      if (count) toast.success(`${count} produk ${done}`);
      if (errors.size) toast.error(`${errors.size} produk gagal ${done}`);
      report(errors);
      choose(rows.filter(p=>errors.has(p.id)));
    }});
  };
  const problems = items.filter(p=>failed.has(p.id));
  if (!items.length) return null;
  return <div className="mb-3 grid gap-2 rounded-lg border border-(--border) bg-(--muted) p-3"><div className="flex flex-wrap items-center gap-2"><span className="mr-auto font-medium" aria-live="polite">{items.length} dipilih{items.length===100 && " (batas)"}</span>
    {actions.map(a=>{ const rows = items.filter(p=>(p.state==="ARCHIVED")===(a[0]==="RESTORE")); return rows.length>0 && <Button key={a[0]} size="sm" variant="outline" disabled={save.isPending} onClick={()=>run(a,rows)}>{a[1]}{rows.length<items.length && ` (${rows.length})`}</Button>; })}
    <Button size="sm" variant="ghost" disabled={save.isPending} onClick={()=>choose([])}>Kosongkan</Button></div>
    {save.isPending && <p role="status" className={muted}>Memproses…</p>}
    {problems.length>0 && <ul role="alert" className="grid gap-1 text-rose-700">{problems.map(p=><li key={p.id}>{p.name}: {explain(failed.get(p.id)!)}</li>)}</ul>}</div>;
}
function List() {
  const url = useUrl();
  const offset = url.number("offset"), id = url.number("product");
  const categories = useAdmin<Category[]>("categories");
  const {data,error} = useAdmin<ShopAdminData["products"]>(id?null:"products"+query({q:url.get("q"),state:url.get("status"),category:url.get("category"),sort:url.get("sort"),offset}));
  const [adding,add] = useState(false);
  // Pilihan disimpan per ID agar tetap ada saat pindah halaman atau mengganti filter.
  const [chosen,choose] = useState(()=>new Map<number,Product>());
  const pick = (rows: Product[], on: boolean) => choose(now=>{ const next = new Map(now); for (const p of rows) if (!on) next.delete(p.id); else if (next.size<100 || next.has(p.id)) next.set(p.id,p); return next; });
  if (id) return <ProductPage key={id} id={id}/>;
  return <Section title="Produk toko" note={data?data.total+" produk":undefined} action={<><Button variant="outline" onClick={()=>url.set({tab:"supplier",view:"katalog"},{reset:true})}>Impor dari supplier</Button><Button onClick={()=>add(true)}><Plus/>Produk</Button></>}>
    <Bar><Search placeholder="Nama atau slug"/><Filter name="status" label="Semua status" options={["DRAFT","PUBLISHED","INACTIVE","OUT_OF_STOCK","ARCHIVED"].map(s=>[s,labels[s]])}/><Filter name="category" label="Semua kategori" options={(categories.data ?? []).map(c=>[String(c.id),c.name])}/><Filter name="sort" label="Terbaru" options={[["name","Nama A–Z"]]}/></Bar>
    {!data?<State error={error}/>:<><Bulk items={[...chosen.values()]} choose={rows=>choose(new Map(rows.map(p=>[p.id,p])))}/>{data.rows.length>0 && <Check label="Pilih semua di halaman ini" checked={data.rows.every(p=>chosen.has(p.id))} onChange={e=>pick(data.rows,e.target.checked)}/>}
      <Table label="Daftar produk" head={["","Produk","Supplier","Kategori","Varian","Stok","Status","Diubah"]} empty="Tidak ada produk yang cocok.">{data.rows.map(p=><tr key={p.id}><td><input type="checkbox" className="size-4 accent-(--primary)" aria-label={"Pilih "+p.name} checked={chosen.has(p.id)} onChange={e=>pick([p],e.target.checked)}/></td>
      <td><button className={link+" max-w-72 truncate"} onClick={()=>url.set({product:p.id})}>{p.name}</button><p className={muted}>{p.slug}{p.featured && " · unggulan"}{p.visibility==="UNLISTED" && " · tidak terdaftar"}</p></td>
      <td><p className="max-w-40 truncate" title={p.suppliers ?? undefined}>{p.suppliers ?? "—"}</p></td><td>{p.category}</td><td>{p.variants}</td><td className="tabular-nums">{!p.variants?"—":p.stock===0?"Habis":p.stock?.toLocaleString("id-ID") ?? "Tidak dinyatakan"}</td><td><Badge status={p.state}/></td><td>{when(p.updatedAt)}</td></tr>)}</Table><PageButtons offset={offset} more={offset+25<data.total} go={n=>url.set({offset:n})}/></>}
    {adding && <Modal title="Produk baru" close={()=>add(false)} wide><ProductForm done={n=>{ add(false); url.set({product:n}); }}/></Modal>}</Section>;
}

const icons = [["panels","Template"],["layers","Layer"],["shapes","Bentuk"],["code","Kode"],["book","Buku"],["key","Lisensi"],["ai","AI"],["brush","Desain"],["game","Game"],["education","Edukasi"],["music","Musik"],["security","Keamanan"],["video","Video"]] as const;
function Categories() {
  const {data,error} = useAdmin<Category[]>("categories");
  const [edit,set] = useState<Category|"new">();
  const save = useSave(()=>set(undefined)), archive = useSave(undefined,"Kategori diarsipkan");
  const c = edit==="new"?undefined:edit;
  return <Section title="Kategori" action={<Button onClick={()=>{ save.reset(); set("new"); }}><Plus/>Kategori</Button>}>{!data?<State error={error}/>:<Table label="Daftar kategori" head={["Nama","Urutan","Produk","Margin minimum","Status",""]} empty="Belum ada kategori.">{data.map(r=><tr key={r.id}>
    <td className="font-medium">{r.name}<p className={muted}>{r.slug}</p></td><td>{r.sortOrder}</td><td>{r.products}</td><td>{r.minimumMargin?percent(r.minimumMargin):"Ikut toko"}</td><td><Badge status={r.archivedAt?"ARCHIVED":r.isActive?"PUBLISHED":"INACTIVE"}/></td>
    <td>{!r.archivedAt && <><Button size="sm" variant="outline" onClick={()=>{ save.reset(); set(r); }}>Ubah</Button>{!r.products && <Button size="sm" variant="ghost" disabled={archive.isPending} onClick={()=>window.confirm("Arsipkan kategori "+r.name+"?") && archive.mutate({path:"categories/"+r.id,method:"DELETE",body:{}})}>Arsipkan</Button>}</>}</td></tr>)}</Table>}
    {edit && <Modal title={c?"Ubah kategori":"Kategori baru"} close={()=>set(undefined)}><form className="grid gap-4" onSubmit={e=>{ e.preventDefault(); const d = values(e.currentTarget);
      save.mutate({path:c?"categories/"+c.id:"categories",method:c?"PATCH":"POST",body:{name:d.name,...(d.slug && {slug:d.slug}),description:d.description||null,icon:d.icon||null,image:d.image||null,sortOrder:Number(d.sortOrder),isActive:"isActive" in d,minimumMargin:d.minimumMargin||null}}); }}>
      <Field label="Nama"><input name="name" className={input} required defaultValue={c?.name}/></Field><Field label="Slug" hint="Kosongkan untuk dibuat dari nama"><input name="slug" className={input} pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={c?.slug}/></Field>
      <Field label="Deskripsi"><textarea name="description" className={area} defaultValue={c?.description ?? ""}/></Field><div className="grid grid-cols-2 gap-3"><Field label="Ikon"><select name="icon" className={input} defaultValue={c?.icon ?? ""}><option value="">Kotak</option>{icons.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></Field>
        <Field label="Urutan"><input name="sortOrder" type="number" min={0} max={9999} required className={input} defaultValue={c?.sortOrder ?? 0}/></Field><Field label="Gambar"><input name="image" className={input} defaultValue={c?.image ?? ""}/></Field><Field label="Margin minimum %"><input name="minimumMargin" inputMode="decimal" className={input} defaultValue={c?.minimumMargin ?? ""}/></Field></div>
      <Check name="isActive" defaultChecked={c?.isActive ?? true} label="Tampil di toko"/><Submit save={save}>Simpan kategori</Submit></form></Modal>}</Section>;
}

function Simulator() {
  const run = useSave<ShopAdminData["simulation"]>(undefined,"");
  const r = run.data;
  return <div className="grid items-start gap-4 lg:grid-cols-2"><Section title="Simulator harga" note="Memakai kalkulator yang sama dengan checkout. Tidak mengubah produk."><form className="grid gap-4" onSubmit={e=>{ e.preventDefault(); const d = values(e.currentTarget);
    const extra = filled(omit(d,["pricingType","markupValue","sellingPrice","supplierPrice","roundingStep"])); run.mutate({path:"pricing/simulate",body:{supplierPrice:d.supplierPrice,rule:ruleOf(d),...extra,...(d.roundingStep && {roundingStep:Number(d.roundingStep)})}}); }}>
    <div className="grid grid-cols-2 gap-3"><Field label="Harga supplier USDT"><input name="supplierPrice" className={input} inputMode="decimal" required placeholder="5.25"/></Field><Field label="Kurs" hint="Kosong memakai kurs aktif"><input name="rate" className={input} inputMode="decimal"/></Field></div><PriceRule/>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{[["feeFlat","Biaya tetap IDR"],["feePercentage","Biaya gateway %"],["discount","Diskon IDR"],["otherCost","Biaya lain IDR"],["rateBuffer","Buffer kurs %"],["roundingStep","Pembulatan IDR"]].map(([k,t])=><Field key={k} label={t}><input name={k} className={input} inputMode="decimal"/></Field>)}</div>
    {run.error && <p role="alert" className="text-rose-700">{run.error.message}</p>}<Button type="submit" disabled={run.isPending}>Hitung</Button></form></Section>
    <Section title="Hasil">{!r?<p className={muted}>Isi harga supplier lalu hitung.</p>:<div aria-live="polite"><div className="text-2xl font-semibold tabular-nums">{currency(r.unitPrice)}</div><p className={muted}>Harga jual · kurs {compact(r.rate)} · buffer {percent(r.rateBuffer)} · pembulatan {currency(String(r.roundingStep))}</p>
      <div className="mt-3"><Row label="Modal" value={currency(r.unitCost)}/><Row label="Harga setelah diskon" value={currency(r.netPrice)}/><Row label="Biaya gateway" value={currency(r.fee)}/><Row label="Laba kotor" value={`${currency(r.grossProfit)} · ${percent(r.grossMargin)}`}/><Row label="Laba bersih" value={`${currency(r.netProfit)} · ${percent(r.netMargin)}`} bold/><Row label="Titik impas" value={currency(r.breakEven)}/></div>
      <p className={"mt-3 rounded-lg p-3 "+(r.protection==="OK"?"bg-emerald-50 text-emerald-800":"bg-amber-50 text-amber-900")}>{{OK:"Lolos batas laba toko.",LOW:"Di bawah batas laba toko. Tidak akan dijual tanpa pengecualian.",LOSS:"Rugi. Tidak akan dijual."}[r.protection]}</p></div>}</Section></div>;
}
function Rates() {
  const {data,error} = useAdmin<ShopAdminData["rates"]>("rates");
  const save = useSave(undefined,"Kurs diperbarui");
  return <Section title="Kurs USDT" note="Diperbarui otomatis tiap jam dari Indodax, cadangan CoinGecko. Kurs manual berlaku sampai pembaruan berikutnya. Atur di Pengaturan."><form className="mb-4 flex flex-wrap items-end gap-2" onSubmit={e=>{ e.preventDefault(); const form = e.currentTarget; save.mutate({path:"rates",body:{rate:values(form).rate}},{onSuccess:()=>form.reset()}); }}>
    <Field label="1 USDT dalam IDR"><input name="rate" className={input} inputMode="decimal" required pattern="[0-9]+([.][0-9]+)?" placeholder="18500"/></Field><Button type="submit" disabled={save.isPending}>Simpan kurs</Button></form>
    {!data?<State error={error}/>:<Table label="Riwayat kurs" head={["Berlaku sejak","Kurs","Sumber"]} empty="Belum ada kurs. Produk tidak bisa dijual.">{data.map(r=><tr key={r.id}><td>{when(r.effectiveAt,true)}</td><td>Rp{compact(r.rate)}</td><td>{{admin:"Manual",indodax:"Indodax",coingecko:"CoinGecko"}[r.source] ?? r.source}</td></tr>)}</Table>}</Section>;
}
export function Products() {
  const view = useUrl().get("view"), can = useCan();
  return <><Views options={[["","Daftar"],["kategori","Kategori"],...(can("shop.pricing.manage")?[["simulator","Simulator harga"],["kurs","Kurs USDT"]] as const:[])]}/>{view==="kategori"?<Categories/>:view==="simulator"?<Simulator/>:view==="kurs"?<Rates/>:<List/>}</>;
}
