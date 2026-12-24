import { BillingLayout } from "@/components/billing/layout";
import { Transaction } from "@/components/billing/orders";

export default function Page() {
  return <BillingLayout title="Detail pesanan"><Transaction mode="order" /></BillingLayout>;
}
