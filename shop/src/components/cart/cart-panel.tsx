"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2, X } from "lucide-react";
import { useShop } from "@/context/shop";
import { money } from "@/lib/billing";
import type { CartRow } from "@/lib/catalog";
import { Cover } from "../catalog/cover";
import { Button } from "../ui/button";

const problems: Record<Exclude<CartRow["status"], "OK">, string> = {
  PRICE_CHANGED: "Harga berubah sejak dimasukkan ke keranjang.", LIMITED: "Jumlah melebihi stok yang tersedia.",
  OUT_OF_STOCK: "Stok habis.", UNAVAILABLE: "Produk tidak lagi dijual.",
};

export function CartRows({ rows }: { rows: CartRow[] }) {
  const shop = useShop();
  return rows.map(row => (
    <div key={row.variantId} className="border-t border-line py-4">
      <div className="flex items-start gap-3">
        <Cover src={row.thumbnail} className="w-1/5 shrink-0" />
        <div className="min-w-0 flex-1">
          <h3 className="font-[580] wrap-anywhere">{row.slug ? <Link href={"/products/" + row.slug} onClick={() => shop.setOpen(false)}>{row.name}</Link> : row.name}</h3>
          <p className="text-[13px] text-muted">{row.variant}</p>
          {row.price && <p className="mt-1 text-[13px] tabular-nums">{row.status === "PRICE_CHANGED" && row.seenPrice && <s className="mr-1.5 text-muted">{money(row.seenPrice)}</s>}{money(row.price)}</p>}
        </div>
        <Button variant="outline" size="icon" disabled={shop.busy} aria-label={`Hapus ${row.name}`} onClick={() => void shop.remove([row.variantId])}><Trash2 /></Button>
      </div>
      {row.maxQuantity > 0 && <div className="mt-3 flex items-center gap-2" role="group" aria-label={`Jumlah ${row.name}`}>
        <Button variant="outline" size="icon" disabled={shop.busy || row.quantity <= 1} aria-label="Kurangi" onClick={() => void shop.put({ ...line(row), quantity: row.quantity - 1 })}><Minus /></Button>
        <output className="w-9 text-center tabular-nums">{row.quantity}</output>
        <Button variant="outline" size="icon" disabled={shop.busy || row.quantity >= row.maxQuantity} aria-label="Tambah" onClick={() => void shop.put({ ...line(row), quantity: row.quantity + 1 })}><Plus /></Button>
      </div>}
      {row.status !== "OK" && <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 border-l-2 border-accent bg-subtle p-2.5 text-[13px]">
        <span>{problems[row.status]}</span>
        {row.status === "PRICE_CHANGED" && <button className="font-medium underline" disabled={shop.busy} onClick={() => void shop.accept(row)}>Pakai harga baru</button>}
        {row.status === "LIMITED" && <button className="font-medium underline" disabled={shop.busy} onClick={() => void shop.put({ ...line(row), quantity: row.maxQuantity })}>Ubah jadi {row.maxQuantity}</button>}
      </div>}
    </div>
  ));
}
const line = ({ variantId, quantity, seenPrice }: CartRow) => ({ variantId, quantity, seenPrice });

export function CartPanel() {
  const { cart, open, setOpen, error, busy, refresh } = useShop();
  const router = useRouter();
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-5 bg-[#11111485]" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-6 max-h-[90dvh] w-[calc(100vw-28px)] max-w-[480px] -translate-1/2 overflow-auto overscroll-contain bg-paper p-5 sm:p-[26px]">
          <Dialog.Close className="absolute top-3.5 right-3.5 size-[34px] border border-stroke bg-paper hover:bg-subtle" aria-label="Tutup"><X /></Dialog.Close>
          <Dialog.Title className="mb-3.5 text-[24px]">Keranjang</Dialog.Title>
          {error && <p role="alert" className="mb-3 border-l-2 border-accent bg-subtle p-3">{error} <button className="font-medium underline" onClick={() => void refresh()}>Muat ulang</button></p>}
          {!cart ? !error && <p role="status">Memuat keranjang…</p> : !cart.rows.length ? (
            <div className="flex flex-col items-center gap-3.5 px-7 pt-8 pb-4 text-center">
              <ShoppingBag className="size-[38px] stroke-[1.4]" />
              <p className="text-muted">Keranjangmu masih kosong.</p>
              <Button size="full" onClick={() => setOpen(false)}>Lanjut belanja</Button>
            </div>
          ) : <>
            <CartRows rows={cart.rows} />
            <div className="flex items-center justify-between border-t border-line py-4"><span>Subtotal</span><strong>{money(cart.subtotal)}</strong></div>
            {!cart.ready && <p className="mb-3 text-[13px] text-muted">Selesaikan produk yang ditandai sebelum checkout.</p>}
            <Button size="full" disabled={!cart.ready || busy} onClick={() => { setOpen(false); router.push("/checkout"); }}>Lanjut ke checkout <ArrowRight /></Button>
            <Button className="mt-[5px]" variant="secondary" size="full" onClick={() => setOpen(false)}>Lanjut belanja</Button>
          </>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
