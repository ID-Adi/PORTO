import { Suspense } from "react";
import { BillingLayout } from "@/components/billing/layout";
import { Orders } from "@/components/billing/orders";

export default function Page() {
  return <BillingLayout title="Pesanan saya"><Suspense fallback={<p>Memuat pesanan…</p>}><Orders /></Suspense></BillingLayout>;
}
