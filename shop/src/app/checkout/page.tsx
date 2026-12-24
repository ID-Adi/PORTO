import { BillingLayout } from "@/components/billing/layout";
import { Checkout } from "@/components/billing/checkout";

export default function Page() {
  return <BillingLayout title="Checkout"><Checkout /></BillingLayout>;
}
