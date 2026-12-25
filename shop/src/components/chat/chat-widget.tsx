"use client";

import { MessageSquare, SendHorizontal, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { useShop } from "@/context/shop";
import { useChat } from "@/hooks/use-chat";
import { maxLength } from "@/lib/chat";
import { Button } from "../ui/button";

const phone = "(max-width: 600px)";
const usePhone = () => useSyncExternalStore(
  notify => { const media = matchMedia(phone); media.addEventListener("change", notify); return () => media.removeEventListener("change", notify); },
  () => matchMedia(phone).matches, () => false);

/** Tinggi layar yang tersisa saat keyboard HP terbuka, supaya kolom pesan tidak tertutup. */
function useScreen(active: boolean) {
  const [style, setStyle] = useState<CSSProperties>();
  useEffect(() => {
    const view = window.visualViewport;
    if (!active || !view) return;
    const fit = () => setStyle({ height: view.height, top: view.offsetTop });
    fit();
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => { view.removeEventListener("resize", fit); view.removeEventListener("scroll", fit); };
  }, [active]);
  return active ? style : undefined;
}

/** iOS tetap menggulir halaman di belakang dialog walau overflow-nya terkunci, jadi halaman dipaku selama chat terbuka. */
function usePinnedPage(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;
    const { style } = document.body, top = window.scrollY, before = style.cssText;
    Object.assign(style, { top: -top + "px", left: "0", right: "0" });
    // Kunci gulir Radix memasang position: relative !important pada body.
    style.setProperty("position", "fixed", "important");
    return () => { style.cssText = before; window.scrollTo({ top, behavior: "instant" }); };
  }, [active]);
}

const time = (value: string) => {
  const date = new Date(value), today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString("id-ID", today ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" });
};

function Bubble({ mine, children, note }: { mine: boolean; children: string; note: ReactNode }) {
  return (
    <li className={`flex max-w-[85%] flex-col gap-1 ${mine ? "items-end self-end" : "items-start self-start"}`}>
      <span className="sr-only">{mine ? "Kamu" : "PAWA Shop"}:</span>
      <p className={`border px-3 py-2 wrap-anywhere whitespace-pre-wrap ${mine ? "border-ink bg-ink text-paper" : "border-stroke bg-paper"}`}>{children}</p>
      <span className="font-mono text-[11px] text-muted">{note}</span>
    </li>
  );
}

export function ChatWidget() {
  const { session } = useShop();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ account: string | null; text: string }>({ account: null, text: "" });
  const chat = useChat(session, open), narrow = usePhone();
  const style = useScreen(open && narrow);
  usePinnedPage(open && narrow);
  const scroller = useRef<HTMLDivElement>(null);
  const { account, thread, outgoing } = chat;
  // Draf tamu ikut saat ia masuk. Draf milik akun tidak tampil untuk orang berikutnya.
  const text = draft.account === null || draft.account === account ? draft.text : "";
  const ready = account !== undefined && !!text.trim() && text.trim().length <= maxLength;

  function submit() {
    if (!ready) return;
    chat.send(text.trim());
    setDraft({ account: null, text: "" });
    scroller.current?.scrollTo({ top: 0 });
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen} modal={narrow}>
      <Dialog.Trigger className={`fixed right-4 bottom-4 z-4 size-12 border border-ink bg-ink text-paper hover:bg-ink/85 md:right-6 md:bottom-6 ${open ? "invisible" : ""}`}
        aria-label={chat.unread ? `Chat, ${chat.unread} pesan baru` : "Chat"}>
        <MessageSquare />
        {chat.unread > 0 && <span aria-hidden className="absolute -top-2 -right-2 min-w-5 bg-accent px-1 text-center font-mono text-xs leading-5 text-[#101012]">{chat.unread > 99 ? "99+" : chat.unread}</span>}
      </Dialog.Trigger>
      <Dialog.Portal>
        {/* Menutup celah saat keyboard atau bilah browser mengubah tinggi layar. Sengaja lebih tinggi dari layar. */}
        <Dialog.Overlay className="fixed inset-x-0 -inset-y-[50vh] z-6 touch-none bg-paper sm:hidden" />
        <Dialog.Content aria-describedby={undefined} style={style} onInteractOutside={e => e.preventDefault()}
          className="fixed inset-x-0 top-0 z-6 flex h-dvh flex-col bg-paper sm:top-auto sm:right-4 sm:bottom-4 sm:left-auto sm:z-4 sm:h-[min(560px,calc(100dvh-32px))] sm:w-[380px] sm:border sm:border-stroke md:right-6 md:bottom-6">
          <header className="flex shrink-0 touch-none items-center sm:touch-auto justify-between gap-3 border-b border-line px-4 py-3">
            <div className="min-w-0">
              <Dialog.Title className="text-base">Chat PAWA Shop</Dialog.Title>
              <p className="truncate text-xs text-muted">{account ? account : "Kamu chat sebagai tamu"}</p>
            </div>
            <Dialog.Close className="size-10 shrink-0 border border-stroke bg-paper hover:bg-subtle" aria-label="Tutup chat"><X /></Dialog.Close>
          </header>

          {/* Kolom terbalik menjaga posisi di pesan terbaru tanpa mengatur gulir dari JavaScript. */}
          <div ref={scroller} tabIndex={0} role="region" aria-label="Isi percakapan" className="flex min-h-0 flex-1 flex-col-reverse overflow-x-hidden overflow-y-auto overscroll-contain bg-subtle p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
            <div className="flex flex-col gap-4">
              {thread?.more && thread.messages.length < 1000 && <Button variant="outline" className="self-center" onClick={chat.older}>Pesan sebelumnya</Button>}
              {!thread && !chat.error && <p role="status" className="text-muted">Memuat percakapan…</p>}
              {thread && !thread.messages.length && !outgoing.length && <div className="text-muted">
                <p>Tulis pertanyaanmu tentang produk atau pesanan. Balasan admin tampil di sini.</p>
                {!account && <p className="mt-2">Tanpa masuk, percakapan hanya tersimpan di browser ini. Masuk ke akun untuk membukanya di perangkat lain.</p>}
              </div>}
              <ol role="log" aria-label="Pesan" className="flex flex-col gap-3">
                {thread?.messages.map(m => <Bubble key={m.clientId ?? m.id} mine={m.author === "BUYER"} note={<time dateTime={m.createdAt}>{time(m.createdAt)}</time>}>{m.body}</Bubble>)}
                {outgoing.map(m => <Bubble key={m.clientId} mine note={m.state === "failed"
                  ? <span className="text-ink">{m.error} <button className="font-medium underline" onClick={chat.retry}>Kirim ulang</button></span>
                  : m.state === "sent" ? "Terkirim" : "Mengirim…"}>{m.text}</Bubble>)}
              </ol>
              {thread?.status === "RESOLVED" && <p className="border-t border-line pt-3 text-xs text-muted">Percakapan ini ditandai selesai. Kirim pesan untuk membukanya lagi.</p>}
            </div>
          </div>

          {chat.error && <p role="alert" className="shrink-0 border-t border-line border-l-2 border-l-accent px-4 py-2 text-[13px]">{chat.error} <button className="font-medium underline" onClick={() => void chat.sync()}>Muat ulang</button></p>}
          <form className="flex shrink-0 items-end gap-2 border-t border-line p-3 pb-[max(12px,env(safe-area-inset-bottom))]" onSubmit={e => { e.preventDefault(); submit(); }}>
            <textarea aria-label="Tulis pesan" placeholder="Tulis pesan" rows={2} maxLength={maxLength} value={text}
              onChange={e => setDraft({ account: account ?? null, text: e.target.value })}
              onKeyDown={e => { if (!narrow && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
              className="max-h-32 min-h-11 min-w-0 flex-1 resize-none overscroll-contain border border-stroke bg-paper px-3 py-2 text-base field-sizing-content sm:text-sm" />
            <Button type="submit" size="icon" className="size-11!" disabled={!ready} aria-label="Kirim pesan"><SendHorizontal /></Button>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
