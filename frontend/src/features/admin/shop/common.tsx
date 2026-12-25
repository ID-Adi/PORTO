import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BACKEND_URL } from "@/lib/backend-url";
import type { FinanceReport, ShopPermission } from "@porto/api";

export type Report = FinanceReport;
export const currency = (n: string | null | undefined) => n == null ? "—" : (n.startsWith("-") ? "−Rp" : "Rp") + BigInt(n.replace("-","")).toLocaleString("id-ID");
export const compact = (n: string | null | undefined) => n == null ? "—" : n.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/,"").replace(".",",").replace(/^-/,"−");
export const percent = (n: string | null | undefined) => n == null ? "—" : Number(n).toLocaleString("id-ID",{maximumFractionDigits:2}).replace("-","−") + "%";
export const when = (date: Date | string, time = false) => new Date(date).toLocaleString("id-ID", {
  dateStyle: "medium", ...(time && { timeStyle:"short" }), timeZone:"Asia/Makassar",
});
export const today = (back = 0) => new Date(Date.now() + 28800000 - back * 86400000).toISOString().slice(0,10);
export const duration = (seconds: number | null) => seconds == null ? "—" : seconds < 120 ? seconds+" dtk" : seconds < 7200 ? Math.round(seconds/60)+" mnt" : Math.round(seconds/3600)+" jam";
export const box = "min-w-0 rounded-xl border border-(--border) bg-(--card) p-4 sm:p-5";
export const input = "h-9 w-full min-w-0 rounded-lg border border-(--border) bg-(--card) px-2.5 text-sm text-(--foreground) focus:outline-2 focus:outline-(--primary)";
export const area = input.replace("h-9","min-h-20 py-2");
export const muted = "text-xs text-(--muted-foreground)";
export const heading = "text-base font-semibold tracking-tight";
export const link = "cursor-pointer text-left font-medium text-(--primary) underline-offset-4 hover:underline";
export const table = "w-full whitespace-nowrap text-left text-sm tabular-nums [&_td]:border-t [&_td]:border-(--border) [&_td]:px-3 [&_td]:py-2.5 [&_th]:bg-(--muted) [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-xs [&_th]:font-medium [&_th]:text-(--muted-foreground)";

const messages: Record<string,string> = {
  SUPPLIER_AUTH:"Supplier menolak akses. Periksa kunci di backend.",
  SUPPLIER_LIMIT:"Batas permintaan supplier tercapai. Coba lagi nanti.",
  SUPPLIER_DISABLED:"Akses supplier belum aktif. Periksa konfigurasi backend dan status supplier.",
  SUPPLIER_UNAVAILABLE:"Respons supplier tidak tersedia atau tidak valid. Coba lagi nanti.",
  INVALID_INPUT:"Periksa format dan nilai isian.", UNAUTHORIZED:"Silakan masuk kembali.", FORBIDDEN:"Akun ini tidak punya izin untuk tindakan tersebut.",
  KEY_CONFLICT:"Catatan ini sudah diproses atau dikoreksi. Muat ulang data.", INVALID_STATE:"Status sudah berubah atau transaksi masih diproses.",
  REFUND_LIMIT:"Nominal atau jumlah unit melebihi sisa hak refund.", REFUND_ALLOCATION:"Rincian per item harus sama dengan nominal refund. Selisih hanya boleh dari biaya pelanggan.",
  FOUR_EYES:"Refund harus disetujui orang lain, bukan pemintanya.", CAPABILITY_UNAVAILABLE:"Tindakan ini tidak didukung untuk transaksi ini.", UNIT_COUNT:"Jumlah isi harus sama dengan jumlah unit.",
  FILE_TYPE:"Isi file tidak cocok dengan jenisnya. Gunakan .md, .pdf, .png, .jpg, .webp atau .gif.", FILE_SIZE:"Lampiran terlalu besar. Maksimal 5 MB per file dan 8 MB seluruhnya.",
  LIMIT:"Periksa batas nominal.", NOT_FOUND:"Data tidak ditemukan.", VERSION_CONFLICT:"Pengaturan sudah diubah orang lain. Muat ulang lalu ulangi.",
  SLUG_USED:"Slug sudah dipakai.", SKU_USED:"SKU sudah dipakai.", ARCHIVED:"Data sudah diarsipkan.", CATEGORY_USED:"Kategori masih dipakai produk.",
  NOT_SELLABLE:"Belum ada varian yang bisa dijual. Periksa stok, kurs dan batas laba.", TARGET_IMPOSSIBLE:"Target margin tidak mungkin dicapai dengan biaya ini.",
  REFERENCE_REQUIRED:"Isi ID order supplier.", REFERENCE_USED:"ID order supplier sudah dipakai pesanan lain.", ALREADY_PURCHASED:"Unit ini sudah dibeli di supplier.",
  CONFIRMATION_REQUIRED:"Konfirmasi dulu bahwa supplier belum memproses pembelian ini.", ALREADY_SETTLED:"Transaksi sudah masuk settlement lain.",
  PENDING_PURCHASES:"Masih ada pembelian yang hasilnya belum pasti.", STALE_BALANCE:"Buku berubah setelah saldo dibaca. Cek saldo lagi.",
  FORMAT_UNAVAILABLE:"PDF hanya untuk laba rugi dan arus kas.", RATE_REQUIRED:"Kurs USDT belum tersedia.", RATE_STALE:"Kurs USDT sudah melewati umur maksimum.",
  MARGIN_BLOCKED:"Harga di bawah batas laba.", COST_REVIEW:"Kenaikan harga supplier perlu disetujui.", UNAVAILABLE:"Produk tidak tersedia di supplier.", FAILED:"Baris gagal diproses.",
};
export const explain = (code: string) => messages[code] ?? code;
export async function request<T>(path: string, body?: object, method = "POST"): Promise<T> {
  const response = await fetch(BACKEND_URL + "/api/admin/shop/" + path, {
    credentials:"include", cache:"no-store", redirect:"error", signal:AbortSignal.timeout(body && "files" in body ? 180000 : 60000),
    ...(body && { method, body:JSON.stringify(body), headers:{"Content-Type":"application/json"} }),
  });
  if (response.status === 429) throw Error("Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.");
  const result = await response.json().catch(() => null);
  if (!response.ok || result == null) throw Error(messages[result?.error] ?? "Layanan Shop tidak tersedia.");
  return result;
}
export async function download(path: string, name: string) {
  const response = await fetch(BACKEND_URL + "/api/admin/shop/" + path, { method:"POST", body:"{}", headers:{"Content-Type":"application/json"},
    credentials:"include", cache:"no-store", redirect:"error", signal:AbortSignal.timeout(60000) });
  if (!response.ok) throw Error(messages[(await response.json().catch(() => null))?.error] ?? "Berkas tidak bisa diunduh.");
  const url = URL.createObjectURL(await response.blob());
  Object.assign(document.createElement("a"),{href:url,download:name}).click();
  setTimeout(() => URL.revokeObjectURL(url),60000);
}
export function useAdmin<T>(path: string | null) {
  return useQuery({ queryKey:["admin-shop",path], queryFn:() => request<T>(path!), enabled:path !== null, gcTime:0, retry:false,
    refetchInterval:60000, refetchOnWindowFocus:true, placeholderData:keepPreviousData });
}
export function useSave<T = unknown>(done?: (result: T) => void, message = "Perubahan disimpan") {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({path,body,method}:{path:string;body:object;method?:string}) => request<T>(path,body,method),
    onSuccess: async result => {
      await client.invalidateQueries({ queryKey:["admin-shop"] });
      if (message) toast.success(message);
      done?.(result);
    },
    onError: err => toast.error(err.message),
  });
}

/** Tab, filter dan halaman hidup di URL supaya tahan refresh, mundur dan maju. */
export function useUrl() {
  const params = useSearchParams();
  const set = useCallback((patch: Record<string,string|number|null|undefined>, options: {reset?:boolean;replace?:boolean} = {}) => {
    const now = new URLSearchParams(window.location.search);
    const next = options.reset ? new URLSearchParams([...now].filter(([k]) => ["from","to","group"].includes(k))) : now;
    for (const [k,v] of Object.entries(patch)) if (v) next.set(k,String(v)); else next.delete(k);
    window.history[options.replace?"replaceState":"pushState"](null,"","?"+next);
  },[]);
  return { get:(key: string) => params.get(key) ?? "", number:(key: string) => { const n = Number(params.get(key)); return Number.isSafeInteger(n) && n > 0 ? n : 0; }, set };
}
export const query = (values: Record<string,string|number|undefined>) => "?" + new URLSearchParams(Object.entries(values).flatMap(([k,v]) => v ? [[k,String(v)]] : []));

export const Me = createContext<ShopPermission[]>([]);
export function useCan() { const held = useContext(Me); return (p: ShopPermission) => held.includes(p); }

export function Row({label,value,bold=false}:{label:ReactNode;value:ReactNode;bold?:boolean}) {
  return <div className={"flex justify-between gap-4 py-2 tabular-nums " + (bold ? "border-t border-(--border) font-semibold" : "")}>
    <span>{label}</span><span className="text-right wrap-anywhere">{value}</span></div>;
}
export const labels: Record<string,string> = {
  WAITING_PAYMENT:"Menunggu bayar", PROCESSING:"Diproses", PARTIALLY_COMPLETED:"Sebagian selesai", COMPLETED:"Selesai",
  REVIEW:"Perlu tinjauan", MANUAL_REVIEW:"Perlu tinjauan", FAILED:"Gagal", CANCELLED:"Dibatalkan", EXPIRED:"Kedaluwarsa",
  CREATED:"Dibuat", PAID:"Lunas", UNPAID:"Belum bayar", REFUNDED:"Refund penuh", PARTIALLY_REFUNDED:"Refund sebagian", PENDING:"Menunggu", REQUESTED:"Menunggu persetujuan", APPROVED:"Disetujui", REJECTED:"Ditolak",
  CLAIMED:"Diproses", DELIVERED:"Terkirim", WAITING:"Menunggu", READY:"Dalam antrean", POLLING:"Cek aktivasi", ACTIVATION_PENDING:"Menunggu aktivasi",
  DUPLICATE_PAYMENT:"Bayar ganda", LATE_PAYMENT:"Terlambat", NONE:"Belum masuk batch", PARTIALLY_SETTLED:"Cair sebagian", SETTLED:"Cair", RECONCILED:"Direkonsiliasi", DISPUTED:"Berselisih",
  DRAFT:"Draf", PUBLISHED:"Tayang", INACTIVE:"Nonaktif", OUT_OF_STOCK:"Stok habis", ARCHIVED:"Arsip", SUCCESS:"Berhasil", RUNNING:"Berjalan",
  MATCHED:"Cocok", OPEN:"Selisih terbuka", ADJUSTED:"Dikoreksi", EXPLAINED:"Dijelaskan", SUPERSEDED:"Diganti pembacaan baru",
  CRITICAL:"Kritis", WARNING:"Peringatan", INFO:"Info", PROCESSED:"Diproses", RETRY:"Diulang", IGNORED:"Diabaikan", EXISTS:"Sudah ada", CLOSED:"Ditutup",
};
export function Badge({status}:{status:string}) {
  const color = ["PAID","COMPLETED","DELIVERED","PUBLISHED","SUCCESS","MATCHED","SETTLED","RECONCILED","PROCESSED"].includes(status) ? "bg-emerald-50 text-emerald-800" :
    /^(FAILED|CRITICAL|DISPUTED|REJECTED)$/.test(status) ? "bg-rose-50 text-rose-800" :
    /REVIEW|DUPLICATE|LATE|OPEN|WARNING|OUT_OF|REQUESTED|RETRY/.test(status) ? "bg-amber-50 text-amber-900" : "bg-(--muted) text-(--foreground)";
  return <span className={"inline-flex rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap " + color}>{labels[status] ?? status}</span>;
}
export function Modal({title,close,children,wide=false}:{title:string;close:()=>void;children:ReactNode;wide?:boolean}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  },[]);
  return <dialog ref={ref} onCancel={e=>{ if (e.target===e.currentTarget) { e.preventDefault(); close(); } }} aria-label={title}
    className={"fixed inset-0 m-auto max-h-[90dvh] w-[calc(100vw-28px)] overflow-auto rounded-xl border border-(--border) bg-(--card) p-5 text-sm text-(--foreground) shadow-lg backdrop:bg-slate-950/35 "+(wide?"max-w-4xl":"max-w-xl")}>
    <header className="mb-4 flex items-center justify-between gap-2"><h2 className="text-lg font-semibold wrap-anywhere">{title}</h2>
      <Button size="icon" variant="ghost" type="button" aria-label="Tutup" onClick={close}><X /></Button></header>
    {children}
  </dialog>;
}
export function PageButtons({offset,more,go,step=25}:{offset:number;more:boolean;go:(n:number)=>void;step?:number}) {
  if (!offset && !more) return null;
  return <div className="mt-4 flex items-center justify-between gap-2">
    <Button size="sm" variant="outline" disabled={!offset} onClick={()=>go(Math.max(0,offset-step))}>Sebelumnya</Button>
    <span className={muted}>Halaman {1 + Math.floor(offset/step)}</span>
    <Button size="sm" variant="outline" disabled={!more} onClick={()=>go(offset+step)}>Berikutnya</Button>
  </div>;
}
export function State({error}:{error:Error|null}) {
  return <p role={error?"alert":"status"} className={box}>{error?.message ?? "Memuat data…"}</p>;
}
export function useKey() { return useState(() => crypto.randomUUID())[0]; }

export function Field({label,hint,children,className=""}:{label:string;hint?:string;children:ReactNode;className?:string}) {
  return <label className={"grid content-start gap-1.5 "+className}><span className="font-medium">{label}</span>{children}{hint && <span className={muted}>{hint}</span>}</label>;
}
export function Check({label,...props}:{label:string}&React.ComponentProps<"input">) {
  return <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="size-4 accent-(--primary)" {...props}/>{label}</label>;
}
export function Submit({save,children}:{save:{isPending:boolean;error:Error|null};children:ReactNode}) {
  return <div className="grid gap-2">{save.error && <p role="alert" className="text-rose-700">{save.error.message}</p>}
    <Button type="submit" disabled={save.isPending}>{save.isPending?"Menyimpan…":children}</Button></div>;
}
export const values = (form: HTMLFormElement) => Object.fromEntries([...new FormData(form)].map(([k,v]) => [k,String(v).trim()]));
/** Isian kosong tidak dikirim, sehingga nilai bawaan backend berlaku. */
export const filled = (data: Record<string,string>) => Object.fromEntries(Object.entries(data).filter(([,v]) => v !== ""));

export function Table({head,children,empty,label}:{head:string[];children:ReactNode[];empty:string;label:string}) {
  if (!children.length) return <p className={muted+" py-3"}>{empty}</p>;
  return <div className="overflow-x-auto rounded-lg border border-(--border) focus-visible:outline-2 focus-visible:outline-(--primary)" tabIndex={0} role="region" aria-label={label}>
    <table className={table}><thead><tr>{head.map((h,i)=><th key={i} scope="col">{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
export function Section({title,note,action,children}:{title:string;note?:string;action?:ReactNode;children:ReactNode}) {
  return <section className={box}><header className="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div><h2 className={heading}>{title}</h2>{note && <p className={muted}>{note}</p>}</div>{action && <div className="flex flex-wrap gap-2">{action}</div>}</header>{children}</section>;
}
export function Views({options}:{options:readonly (readonly [string,string])[]}) {
  const url = useUrl();
  const view = url.get("view") || options[0]?.[0];
  return <nav aria-label="Bagian" className="mb-4 flex gap-2 overflow-x-auto pb-1">{options.map(([id,title],i)=>
    <Button key={id} size="sm" variant={view===id?"secondary":"outline"} aria-current={view===id?"page":undefined}
      onClick={()=>url.set({tab:url.get("tab"),view:i?id:""},{reset:true})}>{title}</Button>)}</nav>;
}
export function Search({placeholder}:{placeholder:string}) {
  const url = useUrl();
  return <form role="search" className="flex min-w-0 flex-1 gap-2 sm:max-w-80" onSubmit={e=>{ e.preventDefault(); url.set({q:values(e.currentTarget).q,offset:0}); }}>
    <input key={url.get("q")} type="search" name="q" maxLength={120} defaultValue={url.get("q")} className={input} placeholder={placeholder} aria-label={placeholder}/>
    <Button type="submit" variant="outline" className="h-9">Cari</Button></form>;
}
export function Filter({name,label,options}:{name:string;label:string;options:readonly (readonly [string,string])[]}) {
  const url = useUrl();
  return <select aria-label={label} className={input+" sm:w-auto!"} value={url.get(name)} onChange={e=>url.set({[name]:e.target.value,offset:0})}>
    <option value="">{label}</option>{options.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>;
}
export const Bar = ({children}:{children:ReactNode}) => <div className="mb-4 grid grid-cols-2 gap-2 *:first:col-span-2 sm:flex sm:flex-wrap sm:items-center">{children}</div>;
