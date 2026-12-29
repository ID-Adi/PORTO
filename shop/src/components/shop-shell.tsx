"use client";

import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { CartPanel } from "./cart/cart-panel";
import { ShopHeader } from "./shop-header";

export function ShopShell({ savedOnly = null, children }: { savedOnly?: boolean | null; children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-screen w-[calc(100%-16px)] max-w-[1136px] flex-col border-x border-line md:w-[calc(100%-24px)] xl:w-[calc(100%-48px)]">
      <ShopHeader savedOnly={savedOnly} />
      <main className="flex-1">{children}</main>
      {/* Katalog punya dua tombol melayang di kanan bawah, jadi footer diberi ruang lebih supaya tautannya tidak tertutup. */}
      <footer className={`screen-line flex items-center justify-between border-t border-line p-gutter font-mono text-xs font-[450] text-muted ${savedOnly === null ? "pb-20" : "pb-32"}`}>
        <span>© 2026 PAWA Shop</span>
        <a className="hover:text-ink" target="_blank" rel="noreferrer" href="https://pawa.my.id">pawa.my.id <ArrowUpRight /></a>
      </footer>
      <CartPanel />
    </div>
  );
}
