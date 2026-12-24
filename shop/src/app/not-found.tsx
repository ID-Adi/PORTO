import Link from "next/link";
import { ShopShell } from "@/components/shop-shell";

export default function NotFound() {
  return <ShopShell>
    <section className="flex flex-col items-center gap-3.5 px-4 py-20 text-center">
      <h1 className="text-[24px] font-semibold tracking-tight">Halaman tidak ditemukan</h1>
      <p className="text-muted">Produk mungkin sudah tidak dijual atau alamatnya berubah.</p>
      <Link className="h-[38px] bg-ink px-[15px] font-medium text-paper" href="/">Buka katalog</Link>
    </section>
  </ShopShell>;
}
