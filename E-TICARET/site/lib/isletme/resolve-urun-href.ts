import { findCatalogHitByExactName } from "@/lib/catalog-search-fallback";
import { shopProductPath } from "@/lib/isletme/urun-href";
import { getMeiliAdmin, PRODUCTS_INDEX } from "@/lib/meilisearch";
import { foldTr } from "@/lib/search-query";

type NamedHit = { name?: string; brand?: string; url?: string };

function foldName(value: string): string {
  return foldTr(value)
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pickHref(hits: NamedHit[], name: string, brand: string): string | null {
  const want = foldName(name);
  const wantBrand = foldName(brand);
  if (!want) return null;
  const exact = hits.filter((hit) => foldName(String(hit.name || "")) === want);
  const branded = wantBrand
    ? exact.find((hit) => foldName(String(hit.brand || "")) === wantBrand)
    : undefined;
  const chosen = branded || exact[0];
  return chosen ? shopProductPath(chosen.url) : null;
}

/** Kayıtlı adres yoksa ürün adı (ve marka) ile vitrin linkini bulur. */
export async function resolveProductPath(input: {
  href?: unknown;
  ad?: unknown;
  marka?: unknown;
}): Promise<string | null> {
  const direct = shopProductPath(input.href);
  if (direct) return direct;
  const name = String(input.ad ?? "").trim();
  if (name.length < 4) return null;
  const brand = String(input.marka ?? "").trim();
  const hits: NamedHit[] = [];
  try {
    const client = getMeiliAdmin();
    if (client) {
      const res = await client.index(PRODUCTS_INDEX).search(name, { limit: 8 });
      for (const hit of res.hits || []) hits.push(hit as NamedHit);
    }
  } catch {
    /* yedek katalog */
  }
  const fromIndex = pickHref(hits, name, brand);
  if (fromIndex) return fromIndex;
  try {
    const hit = await findCatalogHitByExactName(name, brand);
    return hit ? shopProductPath(hit.url) : null;
  } catch {
    return null;
  }
}

export async function withKalemUrunLinks<T extends { kalemler: unknown[] }>(row: T): Promise<T> {
  const kalemler = await Promise.all(
    (row.kalemler || []).map(async (item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return item;
      const rec = { ...(item as Record<string, unknown>) };
      if (shopProductPath(rec.href)) return rec;
      const href = await resolveProductPath({
        href: rec.href || rec.url,
        ad: rec.ad || rec.name || rec.n,
        marka: rec.marka || rec.brand || rec.b,
      });
      if (href) rec.href = href;
      return rec;
    }),
  );
  return { ...row, kalemler };
}
