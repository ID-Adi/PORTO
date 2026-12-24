import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { useShopSession } from "@/hooks/use-shop-session";
import { accountChanged, adopt, chat, explain, waiting, type ChatThread, type Outgoing } from "@/lib/chat";
import { base } from "@/lib/shop-auth";

const watchVisibility = (notify: () => void) => {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
};
export const useVisible = () => useSyncExternalStore(watchVisibility, () => !document.hidden, () => false);

/** Server selalu mengirim potongan terakhir percakapan secara utuh, jadi tidak ada pesan yang terlewat atau ganda. */
export function useChat({ user, update }: ReturnType<typeof useShopSession>, open: boolean) {
  const account = user === undefined ? undefined : user?.email ?? null;
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [queue, setQueue] = useState<Outgoing[]>([]);
  const [failure, setFailure] = useState<{ message: string } | null>(null);
  const visible = useVisible();
  const current = useRef(account), outbox = useRef<Outgoing[]>([]), busy = useRef(false);
  const limit = useRef(50), asked = useRef(0), applied = useRef(0);

  const change = useCallback((next: Outgoing[]) => { outbox.current = next; setQueue(next); }, []);

  const sync = useCallback(async () => {
    const mine = current.current, turn = ++asked.current;
    if (mine === undefined) return;
    try {
      const next = await chat.read(limit.current);
      // Jawaban lama atau milik sesi sebelumnya diabaikan.
      if (turn < applied.current || mine !== current.current) return;
      applied.current = turn;
      if (next.account !== mine) return update(next.account ? { email: next.account } : null);
      setThread(next);
      setFailure(null);
      change(outbox.current.filter(m => m.account !== mine || !next.messages.some(x => x.clientId === m.clientId)));
    } catch (e) { if (mine === current.current) setFailure({ message: (e as Error).message }); }
  }, [change, update]);

  // Satu per satu supaya urutannya tetap.
  const flush = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      for (;;) {
        const next = outbox.current.find(m => m.account === current.current && m.state === "sending");
        if (!next) break;
        const mark = (patch: Partial<Outgoing>) => change(outbox.current.map(m => m.clientId === next.clientId ? { ...m, ...patch } : m));
        try {
          await chat.send(next);
          mark({ state: "sent" });
        } catch (e) {
          // Sesudah gangguan, sisanya ikut menunggu agar tidak mendahului pesan ini.
          change(outbox.current.map(m => m.account === next.account && m.state === "sending" ? { ...m, state: "failed", error: m.clientId === next.clientId ? explain(e) : "Belum terkirim." } : m));
          if (!accountChanged(e)) continue;
        }
        await sync();
      }
    } finally { busy.current = false; }
  }, [change, sync]);

  useEffect(() => {
    current.current = account;
    if (account === undefined) return;
    limit.current = 50;
    // Membaca sesudah masuk juga membuat server menautkan percakapan tamu ke akun ini.
    const timer = setTimeout(() => { change(adopt(outbox.current, account)); void sync(); void flush(); });
    return () => clearTimeout(timer);
  }, [account, change, flush, sync]);

  const shown = thread && thread.account === account ? thread : null;
  const started = !!shown?.started;
  useEffect(() => {
    if (!base || !started || !visible) return;
    let source: EventSource | undefined, retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      const now = source = new EventSource(new URL("/api/shop/chat/stream", base), { withCredentials: true });
      // "ready" juga datang setiap kali tersambung ulang, jadi pesan selama putus ikut terbaca.
      now.addEventListener("ready", () => void sync());
      now.addEventListener("change", () => void sync());
      now.onerror = () => {
        if (now.readyState !== EventSource.CLOSED) return;
        void sync();
        retry = setTimeout(connect, 15_000);
      };
    };
    connect();
    return () => { clearTimeout(retry); source?.close(); };
  }, [account, started, sync, visible]);

  // Pembacaan yang gagal diulang sendiri, supaya pesan yang sudah diberitahukan tidak tertinggal.
  useEffect(() => {
    if (!failure || !visible || !(open || started)) return;
    const timer = setTimeout(() => void sync(), 8_000);
    return () => clearTimeout(timer);
  }, [failure, open, started, sync, visible]);

  const last = shown?.messages.at(-1)?.id, unread = shown?.unread ?? 0;
  useEffect(() => {
    if (!open || !visible || !unread || !last || account === undefined) return;
    void chat.markRead(account, last).then(sync, () => { /* Dicoba lagi pada pembaruan berikutnya. */ });
  }, [account, last, open, sync, unread, visible]);

  const retry = useCallback(() => {
    change(outbox.current.map(m => m.account === current.current && m.state === "failed" ? { ...m, state: "sending", error: undefined } : m));
    void flush();
  }, [change, flush]);
  useEffect(() => {
    const online = () => { void sync(); retry(); };
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [retry, sync]);

  return {
    account, thread: shown, error: failure?.message, unread, sync, retry,
    outgoing: account === undefined ? [] : waiting(queue, account, shown),
    send(text: string) {
      if (account === undefined) return;
      change([...outbox.current, { clientId: crypto.randomUUID(), text, account, state: "sending" }]);
      void flush();
    },
    older() { limit.current = Math.min(1000, limit.current + 100); void sync(); },
  };
}
