import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ProductView } from "@/components/product/product-view";
import type { Product } from "@/lib/catalog";
import { base } from "@/lib/shop-auth";

type Props = { params: Promise<{ slug: string }> };
// null berarti API tidak terjangkau. Hanya jawaban 404 yang dianggap produk tidak ada.
const read = cache(async (slug: string): Promise<Product | null> => {
  if (!base) return null;
  let response: Response;
  try { response = await fetch(new URL("/api/shop/catalog/products/" + encodeURIComponent(slug), base), { cache: "no-store", signal: AbortSignal.timeout(5000) }); }
  catch { return null; }
  if (response.status === 404 || response.status === 400) notFound();
  return response.ok ? response.json() : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params, product = await read(slug);
  return { title: (product?.seo.title ?? "Produk") + " — PAWA Shop", description: product?.seo.description ?? undefined, alternates: { canonical: "/products/" + slug } };
}
export default async function Page({ params }: Props) {
  const { slug } = await params;
  return <ProductView key={slug} slug={slug} initial={await read(slug)} />;
}
