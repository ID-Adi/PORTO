import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BACKEND_URL } from "@/lib/backend-url";
import type { FinanceReport } from "@porto/api";

export type Report = FinanceReport;
export const currency = (n: string) => "Rp" + BigInt(n).toLocaleString("id-ID");
export const compact = (n: string) => n.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/,"").replace(".",",");
export const when = (date: Date | string, time = false) => new Date(date).toLocaleString("id-ID", {
  dateStyle: "medium", ...(time && { timeStyle:"short" }), timeZone:"Asia/Makassar",
});
export const today = (back = 0) => new Date(Date.now() + 28800000 - back * 86400000).toISOString().slice(0,10);
export const box = "min-w-0 rounded-xl border border-(--border) bg-(--card) p-4 sm:p-5";
export const input = "h-9 min-w-0 rounded-lg border border-(--border) bg-(--card) px-2.5 text-sm text-(--foreground) focus:outline-2 focus:outline-(--primary)";
export const muted = "text-xs text-(--muted-foreground)";
export const heading = "text-base font-semibold tracking-tight";
export const table = "w-full whitespace-nowrap text-left text-sm [&_td]:border-t [&_td]:border-(--border) [&_td]:px-3 [&_td]:py-3 [&_th]:bg-(--muted) [&_th]:p-3 [&_th]:text-xs [&_th]:font-medium [&_th]:text-(--muted-foreground)";
const messages: Record<string,string> = {
  SUPPLIER_AUTH:"ProdSeller menolak akses. Periksa kunci di backend.",
  SUPPLIER_LIMIT:"Batas permintaan ProdSeller tercapai. Coba lagi nanti.",
  SUPPLIER_DISABLED:"Periksa konfigurasi backend dan status ProdSeller.",
  SUPPLIER_UNAVAILABLE:"Respons ProdSeller tidak tersedia atau tidak valid. Coba cek kembali nanti.",
  INVALID_INPUT:"Periksa format dan nilai isian.", UNAUTHORIZED:"Silakan masuk kembali.", FORBIDDEN:"Akses admin diperlukan.",
  KEY_CONFLICT:"Catatan ini sudah diproses atau dikoreksi. Muat ulang data.", INVALID_STATE:"Status berubah atau transaksi masih diproses.",
  REFUND_LIMIT:"Nominal melebihi sisa dana.", LIMIT:"Periksa batas nominal atau coba lagi nanti.", NOT_FOUND:"Data tidak ditemukan.",
};
export async function request<T>(path: string, body?: object, method = "POST"): Promise<T> {
  const response = await fetch(BACKEND_URL + "/api/admin/shop/" + path, {
    credentials:"include", cache:"no-store", redirect:"error", signal:AbortSignal.timeout(25000),
    ...(body && { method, body:JSON.stringify(body), headers:{"Content-Type":"application/json"} }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result == null) throw Error(messages[result?.error] ?? "Layanan Shop tidak tersedia.");
  return result;
}
export function useAdmin<T>(path: string) {
  return useQuery({ queryKey:["admin-shop",path], queryFn:() => request<T>(path), gcTime:0, retry:false,
    refetchInterval:60000, refetchOnWindowFocus:true });
}
export function useSave(done?: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({path,body,method}:{path:string;body:object;method?:string}) => request(path,body,method),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey:["admin-shop"] });
      toast.success("Data Shop diperbarui");
      done?.();
    },
    onError: err => toast.error(err.message),
  });
}
export function Row({label,value,bold=false}:{label:string;value:string;bold?:boolean}) {
  return <div className={"flex justify-between gap-4 py-2 tabular-nums " + (bold ? "border-t border-(--border) font-semibold" : "")}>
    <span>{label}</span><span className="text-right wrap-anywhere">{value}</span></div>;
}
const labels: Record<string,string> = {
  WAITING_PAYMENT:"Menunggu bayar", PROCESSING:"Diproses", PARTIALLY_COMPLETED:"Sebagian selesai", COMPLETED:"Selesai",
  REVIEW:"Perlu tinjauan", MANUAL_REVIEW:"Perlu tinjauan", FAILED:"Gagal", CANCELLED:"Dibatalkan", EXPIRED:"Kedaluwarsa",
  PAID:"Lunas", REFUNDED:"Refund penuh", PARTIALLY_REFUNDED:"Refund sebagian", PENDING:"Menunggu", APPROVED:"Disetujui",
  CLAIMED:"Diproses", DELIVERED:"Terkirim", WAITING:"Menunggu", READY:"Dalam antrean", POLLING:"Cek aktivasi",
  DUPLICATE_PAYMENT:"Bayar ganda", LATE_PAYMENT:"Terlambat",
};
export function Badge({status}:{status:string}) {
  const color = ["PAID","COMPLETED","DELIVERED"].includes(status) ? "bg-emerald-50 text-emerald-800" :
    /REVIEW|FAILED|DUPLICATE|LATE/.test(status) ? "bg-amber-50 text-amber-900" : "bg-(--muted) text-(--foreground)";
  return <span className={"inline-flex rounded-full px-2.5 py-1 text-xs font-medium " + color}>{labels[status] ?? status}</span>;
}
export function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  },[]);
  return <dialog ref={ref} onCancel={close} aria-label={title}
    className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100vw-28px)] max-w-xl overflow-auto rounded-xl border border-(--border) bg-(--card) p-5 text-sm text-(--foreground) shadow-lg backdrop:bg-slate-950/35">
    <header className="mb-4 flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">{title}</h2>
      <Button size="icon" variant="ghost" type="button" aria-label="Tutup" onClick={close}><X /></Button></header>
    {children}
  </dialog>;
}
export function PageButtons({offset,more,go}:{offset:number;more:boolean;go:(n:number)=>void}) {
  return <div className="mt-4 flex items-center justify-between gap-2">
    <Button size="sm" variant="outline" disabled={!offset} onClick={()=>go(offset-15)}>Sebelumnya</Button>
    <span className={muted}>Halaman {1 + offset/15}</span>
    <Button size="sm" variant="outline" disabled={!more} onClick={()=>go(offset+15)}>Berikutnya</Button>
  </div>;
}
export function State({error}:{error:Error|null}) {
  return <p role="status" className={box}>{error?.message ?? "Memuat data…"}</p>;
}
export function useKey() { return useState(() => crypto.randomUUID())[0]; }
