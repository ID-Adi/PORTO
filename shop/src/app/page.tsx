import { Suspense } from "react";
import { Storefront } from "@/components/storefront";

export default function Home() {
  return <Suspense><Storefront /></Suspense>;
}
