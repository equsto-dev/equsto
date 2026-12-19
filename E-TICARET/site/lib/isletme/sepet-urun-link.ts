import { loadCatalogRows, rowToHitFromRow } from "@/lib/catalog-search-fallback";
import { shopProductPath } from "@/lib/isletme/urun-href";
import type { LeadSepetSatir } from "@/lib/lead-sepet";
import { foldTr } from "@/lib/search-query";

export type SepetUrunLinkIndex = {
  byNameBrand: Map<string, string>;
  byName: Map<string, string>;
  byCode: Map<string, string>;
};

function foldName(value: string): string {
  return foldTr(value)
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function foldCode(value: string): string {
  return foldTr(value).replace(/[^a-z0-9]+/g, "");
}

function remember(map: Map<string, string>, key: string, path: string) {
  if (!key) return;
  const prev = map.get(key);
  if (prev == null) {
    map.set(key, path);
    return;
  }
  if (prev !== path) map.set(key, "");
}

export async function sepetUrunLinkIndex(): Promise<SepetUrunLinkIndex> {
  const byNameBrand = new Map<string, string>();
  const byName = new Map<string, string>();
  const byCode = new Map<string, string>();
  const rows = await loadCatalogRows();
  for (const row of rows) {
    const hit = rowToHitFromRow(row);
    const path = hit ? shopProductPath(hit.url) : null;
    if (!hit || !path) continue;
    const name = foldName(hit.name);
    const brand = foldName(hit.brand);
    if (name) {
      remember(byName, name, path);
      if (brand) remember(byNameBrand, `${name}|${brand}`, path);
    }
    for (const code of [hit.sku, hit.model, hit.equsto_kod, hit.marka_urun_kodu]) {
      remember(byCode, foldCode(String(code || "")), path);
    }
  }
  return { byNameBrand, byName, byCode };
}

export function sepetSatirHref(
  index: SepetUrunLinkIndex,
  item: { href?: unknown; n?: unknown; b?: unknown; c?: unknown },
): string {
  const direct = shopProductPath(item.href);
  if (direct) return direct;
  const name = foldName(String(item.n || ""));
  const brand = foldName(String(item.b || ""));
  if (name && brand) {
    const branded = index.byNameBrand.get(`${name}|${brand}`);
    if (branded) return branded;
  }
  if (name) {
    const named = index.byName.get(name);
    if (named) return named;
  }
  const code = foldCode(String(item.c || ""));
  if (code) {
    const coded = index.byCode.get(code);
    if (coded) return coded;
  }
  return "";
}

export function withSepetUrunLinks(
  items: LeadSepetSatir[],
  index: SepetUrunLinkIndex,
): LeadSepetSatir[] {
  return items.map((item) => {
    const href = sepetSatirHref(index, item);
    return href ? { ...item, href } : item;
  });
}

export async function linkLeadSepet(items: LeadSepetSatir[]): Promise<LeadSepetSatir[]> {
  if (!items.length) return items;
  try {
    return withSepetUrunLinks(items, await sepetUrunLinkIndex());
  } catch {
    return items;
  }
}
