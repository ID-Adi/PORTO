"use client";

import Link from "next/link";
import { ArrowLeft, ReceiptText } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { useShopSession } from "@/hooks/use-shop-session";
import { SessionButton } from "../account/account-button";

export const panel = "min-w-0 border border-line bg-paper p-4 sm:p-6";
export const input = "h-10 min-w-0 border border-stroke bg-paper px-3 text-base sm:text-sm";
export const split = "grid items-start gap-4 md:grid-cols-[1.4fr_1fr] xl:gap-7";
export const link = "font-medium underline underline-offset-4 hover:text-muted";
const Email = createContext("");
export const useEmail = () => useContext(Email);

export function BillingLayout({ title, children }: { title: string; children: ReactNode }) {
  const session = useShopSession();
  const { user } = session;
  return (
    <div className="mx-auto min-h-screen max-w-[1080px] border-x border-line">
      <header className="screen-line flex items-center gap-3 px-4 py-4 sm:gap-6 sm:px-7">
        <Link href="/" className="mr-auto font-semibold"><ArrowLeft />PAWA Shop</Link>
        <Link href="/orders" className="font-mono text-xs"><ReceiptText /> Pesanan</Link>
        <SessionButton session={session} />
      </header>
      <div className="dotted-paper relative isolate px-4 py-7 sm:px-7 sm:py-10">
        <h1 className="text-3xl font-semibold tracking-[-.055em] sm:text-5xl">{title}<span className="text-accent">.</span></h1>
        {user && <p className="mt-2 font-mono text-xs wrap-anywhere text-muted">{user.email}</p>}
      </div>
      <div className="hatch screen-line h-3 border-t border-line" />
      <main className="p-4 sm:p-7">
        {user ? <Email.Provider key={user.email} value={user.email}>{children}</Email.Provider> :
          <div className={panel}>{user === undefined ? "Memeriksa sesi…" : "Silakan masuk melalui tombol akun di atas untuk melanjutkan."}</div>}
      </main>
    </div>
  );
}

export function Row({ name, children }: { name: string; children: ReactNode }) {
  return <div className="flex items-start justify-between gap-3 py-1.5 tabular-nums"><span className="text-muted">{name}</span><span className="text-right">{children}</span></div>;
}
