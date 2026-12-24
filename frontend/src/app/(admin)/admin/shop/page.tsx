import { Suspense } from "react";
import { ShopAdmin } from "@/features/admin/shop/dashboard";

export default function AdminShopPage() {
  return <Suspense fallback={<p className="text-sm">Memuat data…</p>}><ShopAdmin /></Suspense>;
}
