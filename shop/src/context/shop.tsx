"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLiveCatalog } from "@/hooks/use-live-catalog";
import { useShopSession } from "@/hooks/use-shop-session";
import { api } from "@/lib/billing";
import { catalog, parseIds, parseLines, type Cart, type CartRow, type Line, type Wish } from "@/lib/catalog";

const cartKey = "pawa-shop-cart-2", wishKey = "pawa-shop-wishlist";
const empty: Cart = { rows: [], subtotal: "0", ready: false };
const load = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Penyimpanan bisa diblokir. State di memori tetap dipakai. */ } };
const linesOf = (cart: Cart): Line[] => cart.rows.map(({ variantId, quantity, seenPrice }) => ({ variantId, quantity, seenPrice }));

function useStore() {
  const session = useShopSession();
  const account = session.user === undefined ? undefined : session.user?.email ?? null;
  const [cart, setCart] = useState<Cart | null>(null);
  const [wishes, setWishes] = useState<Wish[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const generation = useRef(0), seen = useRef(0);
  const revision = useLiveCatalog();

  const refresh = useCallback(async () => {
    if (account === undefined) return;
    const run = ++generation.current;
    try {
      let nextCart: Cart, nextWishes: Wish[];
      const lines = parseLines(load(cartKey)), ids = parseIds(load(wishKey));
      if (account) {
        // Data tamu baru dihapus setelah server menerimanya. Merge memakai jumlah terbesar sehingga aman diulang.
        nextCart = lines.length ? await api<Cart>("cart/merge", { lines }) : await api<Cart>("cart");
        if (lines.length) store(cartKey, []);
        nextWishes = ids.length ? await api<Wish[]>("wishlist", { productIds: ids }) : await api<Wish[]>("wishlist");
        if (ids.length) store(wishKey, []);
      } else {
        nextCart = lines.length ? await catalog.validate(lines) : empty;
        nextWishes = ids.length ? await catalog.lookup(ids) : [];
      }
      if (run !== generation.current) return;
      setCart(nextCart);
      setWishes(nextWishes);
      setError("");
    } catch (e) { if (run === generation.current) setError((e as Error).message); }
  }, [account]);

  useEffect(() => {
    // Perubahan akun mengosongkan tampilan lebih dulu supaya data akun lama tidak terlihat.
    const timer = setTimeout(() => { setCart(null); setWishes(null); void refresh(); });
    const sync = (event: StorageEvent) => { if (!account && [cartKey, wishKey, null].includes(event.key)) void refresh(); };
    window.addEventListener("storage", sync);
    return () => { clearTimeout(timer); window.removeEventListener("storage", sync); };
  }, [account, refresh]);

  useEffect(() => {
    // Menunggu perubahan keranjang yang sedang dikirim supaya hasilnya tidak tertimpa data lama.
    if (busy || seen.current === revision) return;
    seen.current = revision;
    const timer = setTimeout(() => void refresh());
    return () => clearTimeout(timer);
  }, [busy, refresh, revision]);

  const change = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    generation.current++;
    try { await work(); setError(""); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }, []);
  const guest = useCallback(async (lines: Line[]) => {
    const next = lines.length ? await catalog.validate(lines) : empty;
    store(cartKey, lines);
    setCart(next);
  }, []);

  return useMemo(() => {
    const rows = cart?.rows ?? [];
    const put = (line: Line) => change(async () => {
      if (account) return setCart(await api<Cart>("cart/items", line, "PUT"));
      const lines = parseLines(load(cartKey)), index = lines.findIndex(l => l.variantId === line.variantId);
      if (index < 0) lines.push(line); else lines[index] = line;
      await guest(lines);
    });
    return {
      session, cart, wishes, error, busy, open, setOpen, refresh, revision,
      count: rows.reduce((n, r) => n + r.quantity, 0),
      put,
      async add(variantId: number, quantity: number, seenPrice: string) {
        const prior = rows.find(r => r.variantId === variantId);
        const ok = await put({ variantId, quantity: Math.min(100, (prior?.quantity ?? 0) + quantity), seenPrice });
        setOpen(true);
        return ok;
      },
      accept: (row: CartRow) => put({ variantId: row.variantId, quantity: row.quantity, seenPrice: row.price }),
      remove: (ids: number[]) => change(async () => {
        if (account) return setCart(await api<Cart>("cart/remove", { variantIds: ids }));
        await guest(cart ? linesOf(cart).filter(l => !ids.includes(l.variantId)) : []);
      }),
      saved: (productId: number) => !!wishes?.some(w => w.id === productId),
      toggleWish: (productId: number) => change(async () => {
        const has = wishes?.some(w => w.id === productId);
        if (account) return setWishes(has ? await api<Wish[]>("wishlist/" + productId, undefined, "DELETE") : await api<Wish[]>("wishlist", { productIds: [productId] }));
        const ids = parseIds(load(wishKey)).filter(i => i !== productId);
        if (!has) ids.push(productId);
        const next = ids.length ? await catalog.lookup(ids) : [];
        store(wishKey, ids);
        setWishes(next);
      }),
    };
  }, [account, busy, cart, change, error, guest, open, refresh, revision, session, wishes]);
}

const Context = createContext<ReturnType<typeof useStore> | null>(null);
export const ShopProvider = ({ children }: { children: ReactNode }) => <Context.Provider value={useStore()}>{children}</Context.Provider>;
export function useShop() {
  const value = useContext(Context);
  if (!value) throw Error("ShopProvider belum dipasang.");
  return value;
}
