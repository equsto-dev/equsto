import type { Metadata } from "next";
import { buildMarkaMetadata, MarkaSlugPageInner } from "@/lib/shop/marka-slug-page";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  return buildMarkaMetadata(await params, "tr");
}

export default async function MarkaSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <MarkaSlugPageInner slug={slug} lang="tr" />;
}
