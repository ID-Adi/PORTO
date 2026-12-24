import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ShopAdminData } from "@porto/api";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, RotateCcw, SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BACKEND_URL } from "@/lib/backend-url";
import { area, Badge, Bar, box, currency, Filter, link, muted, PageButtons, query, Search, State, useAdmin, useSave, useUrl, when } from "./common";

type Summary = ShopAdminData["chats"]["rows"][number];
/** clientId menetap selama teksnya sama, jadi balasan yang dikirim ulang hanya tersimpan sekali. */
type Draft = { text: string; clientId: string };
const maxLength = 2000;
const who = (chat: { id: number; email: string | null }) => chat.email ?? "Tamu #" + chat.id;

const watchVisibility = (notify: () => void) => {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
};
const useVisible = () => useSyncExternalStore(watchVisibility, () => !document.hidden, () => false);

/** Jumlah percakapan belum dibaca di menu. Sambungan langsungnya memperbarui semua data chat di panel. */
export function ChatCount() {
  const client = useQueryClient();
  const {data} = useAdmin<{count:number}>("chats/unread");
  useEffect(() => {
    let source: EventSource | undefined, retry: ReturnType<typeof setTimeout> | undefined, delay: ReturnType<typeof setTimeout> | undefined;
    let stopped = false, last = 0;
    const filter = { predicate:({queryKey:[scope,path]}:{queryKey:readonly unknown[]}) => scope==="admin-shop" && String(path).startsWith("chats") };
    // Pesan yang datang berdekatan dibaca sekali, paling sering tiap detik. Pembacaan yang gagal diulang.
    const soon = (wait = 200) => { delay ??= setTimeout(async () => {
      delay = undefined; last = Date.now();
      await client.invalidateQueries(filter);
      if (!stopped && client.getQueryCache().findAll(filter).some(q => q.state.status==="error")) soon(5000);
    },Math.max(wait,last+1000-Date.now())); };
    const connect = () => {
      const now = source = new EventSource(BACKEND_URL+"/api/admin/shop/chats/stream",{withCredentials:true});
      now.addEventListener("ready",() => soon());
      now.addEventListener("change",() => soon());
      now.onerror = () => { if (now.readyState===EventSource.CLOSED) { soon(); retry = setTimeout(connect,15000); } };
    };
    connect();
    return () => { stopped = true; clearTimeout(retry); clearTimeout(delay); source?.close(); };
  },[client]);
  return data?.count ? <span className="ml-1.5 rounded-full bg-(--primary) px-1.5 py-0.5 text-xs text-(--primary-foreground) tabular-nums"><span className="sr-only">, belum dibaca </span>{data.count}</span> : null;
}

function Thread({id,draft,write,close}:{id:number;draft:Draft|undefined;write:(draft:Draft|null)=>void;close:()=>void}) {
  const url = useUrl(), visible = useVisible();
  const [limit,grow] = useState(50);
  const {data:d,error} = useAdmin<ShopAdminData["chat"]>(`chats/${id}?limit=${limit}`);
  const scroller = useRef<HTMLDivElement>(null);
  const send = useSave(()=>{ write(null); scroller.current?.scrollTo({top:0}); },"");
  const status = useSave(undefined,"Status percakapan disimpan");
  const {mutate:read} = useSave(undefined,"");
  const last = d?.messages.at(-1)?.id, unread = d?.unread ?? 0;
  useEffect(() => { if (visible && unread && last) read({path:`chats/${id}/read`,body:{upTo:last}}); },[id,last,read,unread,visible]);
  const text = draft?.text ?? "";
  const submit = () => { if (text.trim() && draft && !send.isPending) send.mutate({path:`chats/${id}/messages`,body:{clientId:draft.clientId,text:text.trim()}}); };
  if (!d) return <div className="grid content-start gap-3 p-4"><Button className="justify-self-start lg:hidden" size="sm" variant="outline" onClick={close}><ArrowLeft/>Daftar chat</Button><State error={error}/></div>;
  return <>
    <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-(--border) p-3 sm:px-4">
      <Button className="lg:hidden" size="icon" variant="ghost" aria-label="Kembali ke daftar chat" onClick={close}><ArrowLeft/></Button>
      <div className="min-w-0 flex-1"><h2 className="truncate font-semibold">{who(d)}</h2>
        <p className={muted}>{d.email?`Akun ${d.name}`:"Belum masuk ke akun"} · sejak {when(d.createdAt,true)}</p></div>
      <Button size="sm" variant="outline" disabled={status.isPending} onClick={()=>status.mutate({path:`chats/${id}/status`,body:{status:d.status==="OPEN"?"RESOLVED":"OPEN"}})}>
        {d.status==="OPEN"?<><Check/>Tandai selesai</>:<><RotateCcw/>Buka lagi</>}</Button>
      {d.orders.length>0 && <ul aria-label="Pesanan pembeli" className="flex w-full gap-4 overflow-x-auto pb-1">{d.orders.map(o=><li key={o.id} className="flex shrink-0 items-center gap-2">
        <button className={link+" font-mono text-xs"} onClick={()=>url.set({tab:"pesanan",id:o.id},{reset:true})}>{o.invoice}</button><Badge status={o.status}/><span className={muted}>{currency(o.total)}</span></li>)}</ul>}
    </header>
    {/* Kolom terbalik menjaga posisi di pesan terbaru saat pesan masuk atau riwayat dimuat. */}
    <div ref={scroller} tabIndex={0} role="region" aria-label="Isi percakapan" className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--primary)">
      <div className="grid gap-3">
        {d.more && limit<1000 && <Button className="justify-self-center" size="sm" variant="outline" onClick={()=>grow(n=>Math.min(1000,n+100))}>Pesan sebelumnya</Button>}
        <ol role="log" aria-label="Pesan" className="flex flex-col gap-3">{d.messages.map(m=><li key={m.id} className={"flex max-w-[85%] flex-col gap-1 "+(m.author==="STAFF"?"items-end self-end":"items-start self-start")}>
          <span className="sr-only">{m.author==="STAFF"?"Admin":"Pembeli"}:</span>
          <p className={"rounded-lg border px-3 py-2 wrap-anywhere whitespace-pre-wrap "+(m.author==="STAFF"?"border-(--foreground) bg-(--foreground) text-(--background)":"border-(--border) bg-(--muted)")}>{m.body}</p>
          <span className={muted}>{m.author==="STAFF" && (m.staff ?? "Admin")+" · "}{when(m.createdAt,true)}</span></li>)}</ol>
      </div>
    </div>
    {error && <p role="alert" className="shrink-0 border-t border-(--border) px-4 py-2 text-rose-700">Gagal memperbarui. {error.message}</p>}
    <form className="flex shrink-0 items-end gap-2 border-t border-(--border) p-3" onSubmit={e=>{ e.preventDefault(); submit(); }}>
      <textarea aria-label={"Balas "+who(d)} placeholder="Tulis balasan (Enter untuk kirim)" rows={2} maxLength={maxLength} readOnly={send.isPending} value={text}
        className={area+" max-h-40 min-h-16! flex-1 resize-none field-sizing-content max-sm:text-base"} onChange={e=>write({text:e.target.value,clientId:crypto.randomUUID()})}
        onKeyDown={e=>{ if (e.key==="Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}/>
      <Button type="submit" disabled={!text.trim() || send.isPending}><SendHorizontal/>{send.isPending?"Mengirim…":"Kirim"}</Button>
    </form>
  </>;
}

function Item({chat,active,open}:{chat:Summary;active:boolean;open:()=>void}) {
  return <li><button aria-current={active?"true":undefined} onClick={open}
    className="grid w-full cursor-pointer gap-1 border-b border-(--border) px-4 py-3 text-left hover:bg-(--muted) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--primary) aria-[current]:bg-(--muted)">
    <span className="flex items-center justify-between gap-2"><span className={"truncate "+(chat.unread?"font-semibold":"font-medium")}>{who(chat)}</span>
      {chat.unread>0 && <span className="shrink-0 rounded-full bg-(--primary) px-1.5 py-0.5 text-xs text-(--primary-foreground) tabular-nums">{chat.unread}<span className="sr-only"> belum dibaca</span></span>}</span>
    <span className={"truncate "+(chat.unread?"":"text-(--muted-foreground)")}>{chat.last?.author==="STAFF" && "Admin: "}{chat.last?.text}</span>
    <span className={muted}>{chat.status==="OPEN"?"Terbuka":"Selesai"} · {when(chat.lastMessageAt,true)}</span></button></li>;
}

export function Chats() {
  const url = useUrl(), offset = url.number("offset"), id = url.number("chat");
  const {data,error} = useAdmin<ShopAdminData["chats"]>("chats"+query({q:url.get("q"),status:url.get("status"),offset}));
  // Balasan yang belum dikirim tetap ada saat admin berpindah percakapan.
  const [drafts,keep] = useState<Record<number,Draft|null>>({});
  return <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
    <section aria-label="Daftar chat" className={"min-w-0 "+(id?"max-lg:hidden":"")}>
      <Bar><Search placeholder="Cari email atau isi"/><Filter name="status" label="Semua status" options={[["OPEN","Terbuka"],["RESOLVED","Selesai"]]}/></Bar>
      {!data?<State error={error}/>:<>
        {error && <p role="alert" className="mb-3 text-rose-700">Gagal memperbarui. {error.message}</p>}
        {data.rows.length ? <ul className={box+" overflow-hidden p-0! *:last:*:border-b-0"}>{data.rows.map(c=><Item key={c.id} chat={c} active={c.id===id} open={()=>url.set({chat:c.id})}/>)}</ul>
          : <p className={muted+" py-3"}>{url.get("q")||url.get("status")?"Tidak ada percakapan yang cocok.":"Belum ada percakapan."}</p>}
        <PageButtons offset={offset} more={data.more} go={n=>url.set({offset:n})}/></>}
    </section>
    <section aria-label="Percakapan" className={box+" flex h-[calc(100dvh-14rem)] min-h-[26rem] flex-col p-0! "+(id?"":"max-lg:hidden")}>
      {id ? <Thread key={id} id={id} draft={drafts[id] ?? undefined} write={draft=>keep(all=>({...all,[id]:draft}))} close={()=>url.set({chat:""})}/>
        : <p className={muted+" m-auto p-4"}>Pilih percakapan untuk membaca dan membalas.</p>}
    </section>
  </div>;
}
