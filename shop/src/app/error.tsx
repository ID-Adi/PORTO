"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="flex min-h-screen flex-col items-center justify-center gap-3.5 p-6 text-center">
    <h1 className="text-[24px] font-semibold tracking-tight">Halaman gagal dimuat</h1>
    <p className="text-muted">Transaksi yang sudah dibuat tetap tersimpan di halaman Pesanan.</p>
    <Button onClick={reset}>Coba lagi</Button>
  </main>;
}
