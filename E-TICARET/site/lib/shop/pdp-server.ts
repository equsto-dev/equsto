import {
  catalogUrlSlug,
  isExactCatalogSlug,
  matchCatalogRowByPathSlug,
  pdpSlugAliases,
  publicCatalogCode,
  slugifyCatalogPart,
} from "@/lib/catalog-product-slug";
import { slugifyTr } from "@/lib/slug";
import { resolveCatalogImageFromRow } from "@/lib/catalog-image-resolve";
import { loadEkipmanlarJson } from "@/lib/catalog-json";
import { dataRel, readJsonFile } from "@/lib/legacy-data";
import {
  absoluteAssetUrl,
  feedTitle,
  getSiteOrigin,
  isQuoteOnlyProduct,
  resolveMerchantPriceTry,
} from "@/lib/google-merchant-feed";
import { brandSlugFromName } from "@/lib/brand-shop-redirect";
import {
  collectGmcPhotoRels,
  expandOfferImageUrlList,
} from "@/lib/gmc-additional-images";
import { sortYikamaCatalogRows } from "@/lib/shop/yikama-plp-order";
import { resolveShopDept } from "./category-dept";
import { brandHubFacet } from "./brand-hub";
import { isBarDesignShopProduct } from "@/lib/shop/bar-design-exclusive";
import { isSiteHiddenProduct } from "@/lib/shop/site-hidden-product";
import { SHOP_DEPTS, SHOP_DEPT_SLUGS, isShopDeptSlug, type ShopDeptSlug } from "@/lib/shop/depts";
import { decodeCatalogRowText, decodeHtmlEntities } from "@/lib/text/decode-html-entities";
import type { Metadata } from "next";

type CatalogRow = Record<string, unknown>;

function urlDeptToFileDept(urlDept: string): string {
  if (urlDept === "market-reyonlari") return "market-reyon";
  if (urlDept === "kuvetler") return "set-ustu-mutfak";
  return urlDept;
}

/** tezgah PLP/PDP — eski dolap.json ürünlerini de dahil et (URL birleşik) */
async function loadDeptCatalogRows(urlDept: string): Promise<CatalogRow[]> {
  const fileDept = urlDeptToFileDept(urlDept);
  const primaryRaw =
    (await readJsonFile<CatalogRow[]>(dataRel("dept", `${fileDept}.json`))) || [];
  if (!Array.isArray(primaryRaw)) return [];
  const primary = primaryRaw.filter((row) => !isSiteHiddenProduct(row));
  if (urlDept !== "tezgah") return primary;

  const dolapRaw =
    (await readJsonFile<CatalogRow[]>(dataRel("dept", "dolap.json"))) || [];
  const dolap = Array.isArray(dolapRaw)
    ? dolapRaw.filter((row) => !isSiteHiddenProduct(row))
    : [];
  if (!dolap.length) return primary;

  const seen = new Set(
    primary.map((r) => String(r.id || r.sku || "").toLowerCase()).filter(Boolean),
  );
  const merged = [...primary];
  for (const row of dolap) {
    const key = String(row?.id || row?.sku || "").toLowerCase();
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    merged.push(row);
  }
  return merged;
}

function productImagePath(row: CatalogRow): string {
  return resolveCatalogImageFromRow(row);
}

export type PdpFaqItem = { q: string; a: string };

export type PdpSsrPayload = {
  name: string;
  brand: string;
  description: string;
  deptTitle: string;
  deptHref: string;
  slug: string;
  canonical: string;
  image?: string;
  sku?: string;
  mpn?: string;
  gtin?: string;
  priceTry?: number;
  specs: string[];
  faq: PdpFaqItem[];
  breadcrumbs: { name: string; href?: string }[];
};

export async function findProductForPdp(
  urlDept: string,
  pathSlug: string,
): Promise<{ row: CatalogRow; dept: ShopDeptSlug } | null> {
  if (!isShopDeptSlug(urlDept) || !pathSlug?.trim()) return null;
  if (/^kef25(-|$)/i.test(pathSlug.trim())) return null;
  const slugCandidates = pdpSlugAliases(pathSlug);

  const deptRows = await loadDeptCatalogRows(urlDept);

  const exactInRows = (rows: CatalogRow[] | null | undefined, slug: string) => {
    if (!Array.isArray(rows)) return null;
    for (const row of rows) {
      if (!row || isBarDesignShopProduct(row) || isSiteHiddenProduct(row) || resolveShopDept(row) !== urlDept) continue;
      if (isExactCatalogSlug(row, slug)) return row;
    }
    return null;
  };

  for (const slug of slugCandidates) {
    const exact = exactInRows(deptRows, slug);
    if (exact) return { row: exact, dept: urlDept };
  }

  const matchInRows = (rows: CatalogRow[] | null | undefined, slug: string) => {
    if (!Array.isArray(rows)) return null;
    for (const row of rows) {
      if (!row || isBarDesignShopProduct(row) || isSiteHiddenProduct(row) || resolveShopDept(row) !== urlDept) continue;
      if (matchCatalogRowByPathSlug(row, slug)) return row;
    }
    return null;
  };

  for (const slug of slugCandidates) {
    const deptHit = matchInRows(deptRows, slug);
    if (deptHit) return { row: deptHit, dept: urlDept };
  }

  let ekipRows: CatalogRow[] | null = null;
  try {
    if (!ekipRows) {
      const raw = await loadEkipmanlarJson();
      ekipRows = Array.isArray(raw) ? (raw as CatalogRow[]) : [];
    }
  } catch {
    /* ekipmanlar.json yoksa dept dosyası yeterli */
  }

  const matchEkipRow = (row: CatalogRow, slug: string) => {
    const cid = String(row.id || "").trim().toLowerCase();
    if (cid && (cid === slug || cid.replace(/__/g, "-") === slug)) return true;
    if (catalogUrlSlug(row).toLowerCase() === slug) return true;
    return matchCatalogRowByPathSlug(row, slug);
  };

  for (const slug of slugCandidates) {
    if (!ekipRows) break;
    for (const row of ekipRows) {
      if (!row || isBarDesignShopProduct(row) || isSiteHiddenProduct(row)) continue;
      const rowDept = resolveShopDept(row);
      if (!rowDept || !isShopDeptSlug(rowDept) || rowDept !== urlDept) continue;
      if (matchEkipRow(row, slug)) return { row, dept: urlDept };
    }
  }

  for (const slug of slugCandidates) {
    if (!ekipRows) break;
    for (const row of ekipRows) {
      if (!row || isBarDesignShopProduct(row) || isSiteHiddenProduct(row)) continue;
      const rowDept = resolveShopDept(row);
      if (!rowDept || !isShopDeptSlug(rowDept)) continue;
      if (matchEkipRow(row, slug)) return { row, dept: rowDept };
    }
  }

  return null;
}

/** Client boot — tek ürün satırı (FOUC önleme, anında E-PDP render). */
function cleanSeedLine(raw: unknown): string {
  let text = decodeHtmlEntities(String(raw || ""))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  if (text.startsWith(":")) text = text.slice(1).trim();
  if (!text || /^:?\s*(yok|-|n\/a|null)?$/i.test(text)) return "";
  if (/^fiyat\b/i.test(text) || /\bkdv dahil\b/i.test(text)) return "";
  return text;
}

export function rowToPdpClientSeed(row: CatalogRow, dept: ShopDeptSlug): CatalogRow {
  const out = decodeCatalogRowText({ ...row });
  if (!out.dept) out.dept = dept;
  if (typeof out.sku === "string") out.sku = publicCatalogCode(out.sku);
  if (typeof out.equsto_kod === "string") out.equsto_kod = publicCatalogCode(out.equsto_kod);
  if (typeof out.specs === "string") {
    out.specs = out.specs
      .split(/\r?\n/)
      .map((line) => cleanSeedLine(line))
      .filter(Boolean)
      .join("\n");
  }
  const teknik = Array.isArray(out.teknik_ozellikler)
    ? out.teknik_ozellikler.map((line) => cleanSeedLine(line)).filter(Boolean)
    : [];
  out.teknik_ozellikler = teknik.length ? teknik : catalogSpecLines(out);
  return out;
}

export function rowToPdpSsr(
  row: CatalogRow,
  dept: ShopDeptSlug,
  opts?: { langPrefix?: "" | "/en" },
): PdpSsrPayload {
  const origin = getSiteOrigin();
  const prefix = opts?.langPrefix === "/en" ? "/en" : "";
  const slug = catalogUrlSlug(row);
  
  // Use raw name, avoid duplicate brand prepending in standard UI
  let rawName = decodeHtmlEntities(String(row.name || "Ürün")).trim();
  const brand = decodeHtmlEntities(String(row.brand || "")).trim();
  
  const canonical = `${origin}${prefix}/shop/${dept}/${encodeURIComponent(slug)}`;
  const priceTry = resolveMerchantPriceTry(row);
  const specs = catalogSpecLines(row);
  const description = catalogPdpDescription(row, rawName, brand, specs, priceTry, prefix === "/en");
  const faq = catalogFaq(row, priceTry, prefix === "/en", specs);
  const img = productImagePath(row);
  const isEn = prefix === "/en";

  const mpn = publicCatalogCode(String(row.model || row.sku || row.urun_kodu || ""));
  const sku = publicCatalogCode(String(row.sku || row.id || ""));
  const gtin = String(row.barcode || row.barkod || row.gtin || "").trim();

  // Better Breadcrumbs
  const breadcrumbs: { name: string; href?: string }[] = [];
  breadcrumbs.push({ name: isEn ? "Home" : "Ana Sayfa", href: `${prefix}/` });
  breadcrumbs.push({ name: SHOP_DEPTS[dept].title, href: `${prefix}/shop/${dept}` });
  
  // Category (urun_kategori) - use canonical dept URL (no ?tip= filter params)
  if (row.urun_kategori && String(row.urun_kategori).toLowerCase() !== String(SHOP_DEPTS[dept].title).toLowerCase()) {
    breadcrumbs.push({ 
      name: decodeHtmlEntities(String(row.urun_kategori).trim()), 
      href: `${prefix}/shop/${dept}` 
    });
  }
  // Sub-category (urun_alt_kategori) - use canonical dept URL (no ?tip= filter params)
  if (row.urun_alt_kategori) {
    breadcrumbs.push({ 
      name: decodeHtmlEntities(String(row.urun_alt_kategori).trim()), 
      href: `${prefix}/shop/${dept}` 
    });
  }
  // Brand
  if (brand) {
    const brandSlug = brandSlugFromName(brand);
    breadcrumbs.push({
      name: brand,
      href: brandSlug
        ? `${prefix}/shop/marka/${brandSlug}`
        : `${prefix}/shop/marka/${slugifyTr(brand)}`,
    });
  }

  return {
    name: rawName,
    brand,
    description:
      description ||
      (isEn
        ? `${rawName} — ${brand || "Equsto"} commercial kitchen catalogue.`
        : `${rawName} — ${brand || "Equsto"} endüstriyel mutfak kataloğu.`),
    deptTitle: SHOP_DEPTS[dept].title,
    deptHref: `${prefix}/shop/${dept}`,
    slug,
    canonical,
    image: img ? absoluteAssetUrl(img, origin) : undefined,
    priceTry: priceTry > 0 ? priceTry : undefined,
    sku,
    mpn,
    gtin,
    specs,
    faq,
    breadcrumbs,
  };
}

function normalizeCatalogText(value: unknown): string {
  return decodeHtmlEntities(String(value || ""))
    .replace(/<[^>]+>/g, " ")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function isJunkCatalogLine(text: string, name: string, brand: string): boolean {
  const low = text.toLocaleLowerCase("tr-TR");
  if (!text || /^:?\s*(yok|-|n\/a|null)?$/i.test(text)) return true;
  if (/^fiyat\b/.test(low) || /\bkdv dahil\b/.test(low)) return true;
  if (name && low === name.toLocaleLowerCase("tr-TR")) return true;
  if (brand && low === brand.toLocaleLowerCase("tr-TR")) return true;
  return false;
}

/** Etiketsiz `: 13.6 kg` satırında yalnız katalogdaki değeri bırakır. */
function cleanCatalogSpecLine(raw: unknown, name: string, brand: string): string {
  let text = normalizeCatalogText(raw).replace(/\s+/g, " ").trim();
  if (!text) return "";
  if (text.startsWith(":")) text = text.slice(1).trim();
  if (!text || isJunkCatalogLine(text, name, brand)) return "";
  if (text.length > 220) return "";
  return text;
}

function pushSpecLine(out: string[], seen: Set<string>, line: string): void {
  if (!line || seen.has(line) || out.length >= 24) return;
  seen.add(line);
  out.push(line);
}

function specLinesFromText(raw: unknown, name: string, brand: string): string[] {
  const text = normalizeCatalogText(raw);
  if (!text) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of text.split(/\r?\n|•/)) {
    const line = cleanCatalogSpecLine(part, name, brand);
    if (!line) continue;
    const labeled = line.includes(":") && !line.startsWith(":");
    const shortFact = line.length <= 48;
    if (!labeled && !shortFact) continue;
    pushSpecLine(out, seen, line);
  }
  return out;
}

function olcuSpecLines(row: CatalogRow): string[] {
  const olculer = row.olculer;
  if (!olculer || typeof olculer !== "object") return [];
  const rec = olculer as Record<string, unknown>;
  const num = (key: string): number => {
    const n = Number(String(rec[key] ?? "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };
  const dims = ["uzunluk_mm", "genislik_mm", "derinlik_mm", "yukseklik_mm"]
    .map(num)
    .filter((n) => n > 0);
  // Şenox bazı satırlarda cm değerini _mm alanında tutar; 300 altını mm diye yazma.
  if (!dims.length || Math.max(...dims) < 300) return [];
  const out: string[] = [];
  const add = (key: string, label: string, unit: string) => {
    const n = num(key);
    if (n >= (unit === "mm" ? 40 : 0.01)) out.push(`${label}: ${String(n).replace(".", ",")} ${unit}`);
  };
  add("uzunluk_mm", "Uzunluk", "mm");
  add("genislik_mm", "Genişlik", "mm");
  add("derinlik_mm", "Derinlik", "mm");
  add("yukseklik_mm", "Yükseklik", "mm");
  add("kapasite_lt", "Kapasite", "L");
  add("guc_kw", "Güç", "kW");
  return out;
}

const CATALOG_DIMENSION_LABEL =
  /^(ölçü|olcu|ebat|ebatlar|ebatları|ebatlari|ölçüler|olculer|ölçüleri|olculeri|ürün ölçüleri|urun olculeri|ürün ölçüsü|urun olcusu|dış ölçü|dış ölçüler|dis olcu|dis olculer)(?:\s|\(|$)/i;
const CATALOG_POWER_LABEL = /(?:^|[\s/(-])(güç|guc|gücü|gucu)(?:$|[\s/(:)])/i;
const CATALOG_CAPACITY_LABEL = /kapasite|hacim|kazan/i;
const CATALOG_TEXT_SOURCES = ["specs", "aciklama", "description", "ozti_web_description", "inoksan_shop_description"] as const;

function catalogLabelOf(line: string): string {
  const idx = line.indexOf(":");
  if (idx <= 0 || idx > 48) return "";
  return line.slice(0, idx).trim();
}

function catalogHasDimensionFact(row: CatalogRow, specs: string[]): boolean {
  return Boolean(catalogPageDimension(row, specs));
}

function catalogHasPowerFact(specs: string[]): boolean {
  return specs.some((line) => CATALOG_POWER_LABEL.test(catalogLabelOf(line)));
}

function catalogHasCapacityFact(specs: string[]): boolean {
  return specs.some((line) => CATALOG_CAPACITY_LABEL.test(catalogLabelOf(line)));
}

/** Teknik listede olmayan ölçü, kapasite ve güç satırını katalog metninden alır. */
function appendMissingCatalogFacts(row: CatalogRow, out: string[], seen: Set<string>, name: string, brand: string): void {
  if (catalogHasDimensionFact(row, out) && catalogHasCapacityFact(out) && catalogHasPowerFact(out)) return;
  for (const key of CATALOG_TEXT_SOURCES) {
    for (const line of specLinesFromText(row[key], name, brand)) {
      const label = catalogLabelOf(line);
      if (!label) continue;
      const dimension = CATALOG_DIMENSION_LABEL.test(label);
      const capacity = CATALOG_CAPACITY_LABEL.test(label);
      const power = CATALOG_POWER_LABEL.test(label);
      if (!dimension && !capacity && !power) continue;
      if (dimension && catalogHasDimensionFact(row, out)) continue;
      if (capacity && catalogHasCapacityFact(out)) continue;
      if (power && catalogHasPowerFact(out)) continue;
      const pageDimension = normalizeCatalogText(row.olcu_etiket);
      if (dimension && pageDimension && !dimensionNumbersMatch(line, pageDimension)) continue;
      pushSpecLine(out, seen, line);
      if (out.length >= 24) return;
    }
  }
}

const CATALOG_DIM_TRIPLE =
  /(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm)\b/i;
const CATALOG_DIM_REJECT = /buz|küp|kup|iç ölçü|ic olcu|plaka|paket|ambalaj|basket|sepet|tepsi|disk|filtre|\braf\b/;

function catalogDimTriple(text: string): { key: string; label: string } | null {
  const match = text.match(CATALOG_DIM_TRIPLE);
  if (!match) return null;
  const unit = match[4].toLocaleLowerCase("tr-TR");
  return {
    key: [match[1], match[2], match[3], unit].map((part) => part.replace(",", ".")).join("x"),
    label: `${match[1]} × ${match[2]} × ${match[3]} ${unit}`,
  };
}

/** Uzun katalog paragrafındaki Kapasite ve Güç etiketlerini, satır olarak yoksa alır. */
function appendInlineCatalogFacts(row: CatalogRow, out: string[], seen: Set<string>): void {
  const sources = [
    Array.isArray(row.teknik_ozellikler) ? row.teknik_ozellikler.join("\n") : "",
    ...CATALOG_TEXT_SOURCES.map((key) => String(row[key] || "")),
  ];
  const patterns: { missing: () => boolean; re: RegExp; label: string }[] = [
    { missing: () => !catalogHasCapacityFact(out), re: /(?:^|[\s•])(kapasite)\s*:\s*([^\n•]{1,32})/i, label: "Kapasite" },
    { missing: () => !catalogHasPowerFact(out), re: /(?:^|[\s•])(güç|guc)\s*:\s*([^\n•]{1,32})/i, label: "Güç" },
  ];
  for (const pattern of patterns) {
    if (!pattern.missing()) continue;
    for (const source of sources) {
      const text = normalizeCatalogText(source);
      const match = text.match(pattern.re);
      if (!match) continue;
      const value = match[2]
        .replace(/\s+/g, " ")
        .split(/\s+(?=\p{L}{3,}[^:]{0,24}:)/u)[0]
        .trim();
      if (!value || value.length > 24 || /^(yok|-)$/i.test(value)) continue;
      pushSpecLine(out, seen, `${pattern.label}: ${value}`);
      break;
    }
  }
}

/** Tek bir dış ölçü kalıbı varsa alır. Buz, iç ölçü, plaka, paket ve çelişen ölçüler alınmaz. */
function catalogEmbeddedDimension(row: CatalogRow): string {
  const sources = [
    Array.isArray(row.teknik_ozellikler) ? row.teknik_ozellikler.join("\n") : "",
    ...CATALOG_TEXT_SOURCES.map((key) => row[key]),
  ];
  const found = new Map<string, string>();
  const blocked = new Set<string>();
  for (const source of sources) {
    const text = String(source || "");
    if (!text) continue;
    for (const rawLine of text.split(/\r?\n|•/)) {
      const line = normalizeCatalogText(rawLine);
      if (!line) continue;
      const low = line.toLocaleLowerCase("tr-TR");
      const labeled = low.match(/ürün ölçü(?:sü|leri)?\s*:\s*(.{0,48})/i);
      const triple = catalogDimTriple(labeled ? labeled[1] : line);
      if (!triple) continue;
      if (!labeled && CATALOG_DIM_REJECT.test(low)) {
        blocked.add(triple.key);
        continue;
      }
      if (labeled && CATALOG_DIM_REJECT.test(triple.label.toLocaleLowerCase("tr-TR"))) {
        blocked.add(triple.key);
        continue;
      }
      if (!found.has(triple.key)) found.set(triple.key, triple.label);
    }
  }
  for (const key of blocked) found.delete(key);
  if (found.size !== 1) return "";
  return [...found.values()][0] || "";
}

function catalogSpecLines(row: CatalogRow): string[] {
  const name = normalizeCatalogText(row.name);
  const brand = normalizeCatalogText(row.brand);
  const out: string[] = [];
  const seen = new Set<string>();
  const teknik = Array.isArray(row.teknik_ozellikler) ? row.teknik_ozellikler : [];
  const pageDimension = normalizeCatalogText(row.olcu_etiket);
  for (const line of teknik) {
    const cleaned = cleanCatalogSpecLine(line, name, brand);
    if (
      pageDimension &&
      /^(ölçü|olcu|ebat)(?:\s|\(|:|$)/i.test(cleaned) &&
      !dimensionNumbersMatch(cleaned, pageDimension)
    ) {
      continue;
    }
    pushSpecLine(out, seen, cleaned);
    if (out.length >= 24) return out;
  }
  if (pageDimension) pushSpecLine(out, seen, `Ölçü: ${pageDimension}`);
  if (!out.length) {
    for (const source of [row.specs, row.aciklama, row.description]) {
      for (const line of specLinesFromText(source, name, brand)) {
        pushSpecLine(out, seen, line);
        if (out.length >= 24) break;
      }
      if (out.length) break;
    }
  }
  appendMissingCatalogFacts(row, out, seen, name, brand);
  appendInlineCatalogFacts(row, out, seen);
  const blob = out.join(" ").toLocaleLowerCase("tr-TR");
  const hasDimensionLine = out.some((line) => CATALOG_DIMENSION_LABEL.test(catalogLabelOf(line) || line));
  for (const line of olcuSpecLines(row)) {
    if (hasDimensionLine && /^(uzunluk|genişlik|derinlik|yükseklik):/i.test(line)) continue;
    const value = line.split(":")[1]?.trim().split(" ")[0] || "";
    if (value && blob.includes(value.toLocaleLowerCase("tr-TR"))) continue;
    pushSpecLine(out, seen, line);
  }
  if (!catalogHasDimensionFact(row, out)) {
    const embedded = catalogEmbeddedDimension(row);
    if (embedded) pushSpecLine(out, seen, `Ölçü: ${embedded}`);
  }
  return out;
}

function dimensionNumbersMatch(line: string, label: string): boolean {
  const nums = (text: string) =>
    (text.match(/\d+(?:[.,]\d+)?/g) || []).map((n) => n.replace(",", "."));
  const want = nums(label);
  const got = nums(line);
  return want.length > 0 && want.every((n) => got.includes(n));
}

function catalogPageDimension(row: CatalogRow, specs: string[]): string {
  const label = normalizeCatalogText(row.olcu_etiket);
  if (label) return label;
  return catalogDimensionAnswer(specs);
}

function catalogPriceText(priceTry: number): string {
  return priceTry.toLocaleString("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function specValue(specs: string[], labelRe: RegExp): string {
  for (const line of specs) {
    const idx = line.indexOf(":");
    if (idx <= 0 || idx > 48) continue;
    const label = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (value && labelRe.test(label)) return value;
  }
  return "";
}

function catalogDimensionAnswer(specs: string[]): string {
  const direct = specValue(specs, CATALOG_DIMENSION_LABEL);
  if (direct) return direct;
  const parts: string[] = [];
  const add = (label: string, re: RegExp) => {
    const value = specValue(specs, re);
    if (value) parts.push(`${label} ${value}`);
  };
  add("uzunluk", /^uzunluk(?:\s|\(|$)/i);
  add("genişlik", /^(genişlik|genislik)(?:\s|\(|$)/i);
  add("derinlik", /^derinlik(?:\s|\(|$)/i);
  add("yükseklik", /^(yükseklik|yukseklik)(?:\s|\(|$)/i);
  return parts.join(", ");
}

function catalogLabeledFact(specs: string[], labelRe: RegExp): string {
  for (const line of specs) {
    const idx = line.indexOf(":");
    if (idx <= 0 || idx > 48) continue;
    const label = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (value && labelRe.test(label)) return `${label}: ${value}`;
  }
  return "";
}

function catalogSubjectCode(row: CatalogRow): string {
  const sku = publicCatalogCode(String(row.sku || "")).trim();
  if (sku) return sku;
  return publicCatalogCode(String(row.model || "")).trim();
}

function catalogAnswerLead(
  row: CatalogRow,
  name: string,
  brand: string,
  specs: string[],
  priceTry: number,
): string {
  const code = catalogSubjectCode(row);
  const bits = [productDisplayName(name, brand)];
  if (code && !bits[0].toLocaleLowerCase("tr-TR").includes(code.toLocaleLowerCase("tr-TR"))) {
    bits.push(`Model ${code}`);
  }
  const dimension = catalogPageDimension(row, specs);
  if (dimension) bits.push(`Ölçü: ${dimension}`);
  const capacity = catalogLabeledFact(specs, /kapasite|hacim|kazan/i);
  if (capacity) bits.push(capacity);
  const power = catalogLabeledFact(specs, CATALOG_POWER_LABEL);
  if (power) bits.push(power);
  if (priceTry > 0) bits.push(`Equsto satış fiyatı KDV dahil ₺${catalogPriceText(priceTry)}`);
  if (bits.length < 2 && !specs.length && !code) return "";
  return `${bits.join(". ")}.`.slice(0, 420);
}

function catalogPdpDescription(
  row: CatalogRow,
  name: string,
  brand: string,
  specs: string[],
  priceTry: number,
  isEn: boolean,
): string {
  const sources = [
    row.ozti_web_description,
    row.inoksan_shop_description,
    row.description,
    row.aciklama,
    row.specs,
  ];
  let body = "";
  for (const source of sources) {
    const text = normalizeCatalogText(source).replace(/\s+/g, " ").trim();
    if (text.length < 40) continue;
    if (isJunkCatalogLine(text, name, brand)) continue;
    if (/^:\s*/.test(text) || /\s:\s/.test(text)) continue;
    body = text.slice(0, 1800);
    break;
  }
  if (!body) body = [name, brand, ...specs].filter(Boolean).join(". ").slice(0, 1800);
  if (isEn) return body;
  const lead = catalogAnswerLead(row, name, brand, specs, priceTry);
  if (!lead) return body;
  if (body.toLocaleLowerCase("tr-TR").startsWith(lead.toLocaleLowerCase("tr-TR"))) return body;
  return `${lead} ${body}`.slice(0, 1800);
}

function catalogFaq(
  row: CatalogRow,
  priceTry: number,
  isEn: boolean,
  specs: string[],
): PdpFaqItem[] {
  const raw = Array.isArray(row.faq) ? row.faq : [];
  const out: PdpFaqItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const q = decodeHtmlEntities(String(rec.q || "")).trim();
    const a = decodeHtmlEntities(String(rec.a || "")).trim();
    if (!q || !a) continue;
    out.push({ q, a });
    if (out.length >= 6) break;
  }
  const code = catalogSubjectCode(row);
  const name = decodeHtmlEntities(String(row.name || "")).trim();
  const brand = decodeHtmlEntities(String(row.brand || "")).trim();
  const subject = code || productDisplayName(name, brand);
  if (!isEn && !out.length && subject) {
    const lead = catalogAnswerLead(row, name, brand, specs, 0);
    if (lead) {
      out.push({
        q: `${productDisplayName(name, brand)} nedir?`,
        a: lead,
      });
    }
    const dimension = catalogPageDimension(row, specs);
    if (dimension) {
      out.push({ q: `${subject} ölçüleri nedir?`, a: `Katalog ölçüsü: ${dimension}.` });
    }
    const capacity = catalogLabeledFact(specs, /kapasite|hacim|kazan/i);
    if (capacity) {
      out.push({ q: `${subject} kapasitesi nedir?`, a: `${capacity}.` });
    }
    const power = catalogLabeledFact(specs, CATALOG_POWER_LABEL);
    if (power) {
      out.push({ q: `${subject} gücü nedir?`, a: `${power}.` });
    }
  }
  const limited = out.slice(0, 5);
  if (!isEn && priceTry > 0 && subject && (limited.length || brand || code)) {
    limited.push({
      q: `${subject} fiyatı ne kadar?`,
      a: `Equsto satış fiyatı KDV dahil ₺${catalogPriceText(priceTry)}. Fiyat katalog güncellemesiyle değişebilir; güncel tutar bu ürün sayfasındadır.`,
    });
  }
  return limited;
}

/** Başlıkta kullanılacak marka. "By Kitchen" gibi kısa ilk kelimede markanın tamamı kalır. */
export function productBrandTitleLabel(brand: string): string {
  const b = brand.trim();
  if (!b) return "";
  const first = b.split(/\s+/)[0] || b;
  if (first.length <= 2) return b.length <= 32 ? b : "";
  // "Atalay Endüstriyel Mutfak Ekipmanları" → "Atalay"
  return first;
}

export function productDisplayName(name: string, brand: string): string {
  const n = name.trim();
  const label = productBrandTitleLabel(brand);
  if (!label) return n;
  if (n.toLocaleLowerCase("tr-TR").includes(label.toLocaleLowerCase("tr-TR"))) return n;
  return `${label} ${n}`.trim();
}

export function buildProductMetadata(
  ssr: PdpSsrPayload,
  opts?: { locale?: "tr" | "en"; indexable?: boolean },
): Metadata {
  const isEn = opts?.locale === "en" || ssr.canonical.includes("/en/shop/");
  const indexable = opts?.indexable !== false && !isEn;

  // Unique titles: short brand + name; SKU always kept after truncation
  let core = productDisplayName(ssr.name.replace(/\.$/, "").trim(), ssr.brand);
  const code = (ssr.sku || ssr.mpn || "").trim();
  const suffix = " | Equsto";
  // Reserve room for SKU even when it currently sits inside the long name
  const reservedCode = code ? ` · ${code}` : "";
  const maxCore = Math.max(20, 70 - suffix.length - reservedCode.length);
  if (core.length > maxCore) core = `${core.slice(0, maxCore - 1).trimEnd()}…`;
  const finalCodePart =
    code && !core.toLocaleLowerCase("tr-TR").includes(code.toLocaleLowerCase("tr-TR"))
      ? ` · ${code}`
      : "";
  const title = `${core}${finalCodePart}${suffix}`;

  const description =
    ssr.description.slice(0, 155) +
    (ssr.description.length > 155 ? "…" : "") +
    (isEn ? " Specs, pricing and quote." : " Teknik özellikler ve teklif.");

  const trCanonical = ssr.canonical.replace("://equsto.com/en/", "://equsto.com/");

  return {
    title,
    description,
    robots: indexable
      ? { index: true, follow: true }
      : { index: false, follow: true },
    alternates: {
      canonical: trCanonical,
    },
    openGraph: {
      title,
      description,
      url: trCanonical,
      type: "website",
      ...(ssr.image ? { images: [{ url: ssr.image }] } : {}),
    },
  };
}

export function buildProductJsonLd(ssr: PdpSsrPayload, originalRow?: Record<string, unknown>) {
  const origin = getSiteOrigin();

  const seller = {
    "@type": "Organization",
    name: "Equsto",
    url: origin,
  };

  let priceValue: string | undefined;
  let availability = "https://schema.org/InStock";

  if (originalRow) {
    const fiyatBekleniyor = originalRow.fiyat_bekleniyor as boolean | number | undefined;
    const stok = originalRow.stok as number | string | undefined;
    const mutbexStok = originalRow.mutbex_stok as number | string | undefined;

    if (fiyatBekleniyor) {
      availability = "https://schema.org/PreOrder";
    } else if (typeof stok === "number" && stok <= 0) {
      availability = "https://schema.org/OutOfStock";
    } else if (typeof mutbexStok === "number" && mutbexStok <= 0) {
      availability = "https://schema.org/OutOfStock";
    } else if (typeof stok === "string" && parseInt(stok, 10) <= 0) {
      availability = "https://schema.org/OutOfStock";
    } else if (typeof mutbexStok === "string" && parseInt(mutbexStok, 10) <= 0) {
      availability = "https://schema.org/OutOfStock";
    }

    // Canonical: feed ile birebir aynı hesaplama (KDV dahil TRY) — resolveMerchantPriceTry kullan
    const canonical = resolveMerchantPriceTry(originalRow as Parameters<typeof resolveMerchantPriceTry>[0]);
    if (canonical > 0) {
      priceValue = canonical.toFixed(2);
    }
  }
  if (!priceValue && ssr.priceTry && ssr.priceTry > 0) {
    priceValue = ssr.priceTry.toFixed(2);
  }

  const images = originalRow?.images as string[] | undefined;
  const photoRels = collectGmcPhotoRels(images);
  /** Merchant/PDP: tek foto ürünlerde sentetik zoom şimdilik açık. */
  const expanded = expandOfferImageUrlList(photoRels, origin);
  const imageUrls: string[] | undefined = expanded.length
    ? expanded
    : ssr.image
      ? [ssr.image]
      : undefined;

  const breadcrumbs = buildBreadcrumbsFromKategoriYolu(originalRow, ssr, origin);

  const additionalProperty = (ssr.specs || [])
    .map((line) => {
      const idx = line.indexOf(":");
      if (idx <= 0 || idx > 48) return null;
      const name = line.slice(0, idx).trim();
      const value = line.slice(idx + 1).trim();
      if (!name || !value) return null;
      return { "@type": "PropertyValue", name, value };
    })
    .filter(Boolean);

  const productGraph: Record<string, unknown> = {
    "@type": "Product",
    name: productDisplayName(ssr.name, ssr.brand),
    description: ssr.description,
    image: imageUrls,
    sku: ssr.sku || ssr.slug,
    ...(ssr.mpn ? { mpn: ssr.mpn } : {}),
    ...(ssr.gtin ? { gtin: ssr.gtin } : {}),
    brand: { "@type": "Brand", name: ssr.brand || "Equsto" },
    ...(additionalProperty.length ? { additionalProperty } : {}),
  };

  if (priceValue) {
    productGraph.offers = {
      "@type": "Offer",
      priceCurrency: "TRY",
      price: priceValue,
      availability,
      url: ssr.canonical,
      seller,
    };
  }

  const graph: Record<string, unknown>[] = [
    productGraph,
    {
      "@type": "BreadcrumbList",
      itemListElement: breadcrumbs,
    },
  ];

  if ((ssr.faq || []).length && !ssr.canonical.includes("/en/")) {
    graph.push({
      "@type": "FAQPage",
      "@id": `${ssr.canonical}#faq`,
      mainEntity: ssr.faq.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: { "@type": "Answer", text: item.a },
      })),
    });
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}

function parseTrPrice(priceStr: string): number {
  const cleaned = String(priceStr || "")
    .replace(/₺/g, "")
    .replace(/\+?\s*KDV.*/gi, "")
    .replace(/KDV\s*dahil/gi, "")
    .trim()
    .replace(/\.(?=\d{3}(\D|$))/g, "")
    .replace(",", ".");
  const n = parseFloat(cleaned);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

function buildBreadcrumbsFromKategoriYolu(
  originalRow: Record<string, unknown> | undefined,
  ssr: PdpSsrPayload,
  origin: string
): Array<{ "@type": "ListItem"; position: number; name: string; item?: string }> {
  const breadcrumbs: Array<{ "@type": "ListItem"; position: number; name: string; item?: string }> = [];
  const seenUrls = new Set<string>();

  function addBreadcrumb(name: string, url?: string) {
    if (!name) return;
    // Only add URL if it's a valid canonical URL (not a filter URL)
    if (url) {
      if (seenUrls.has(url)) return;
      seenUrls.add(url);
    }
    breadcrumbs.push({
      "@type": "ListItem",
      position: breadcrumbs.length + 1,
      name: name.trim(),
      ...(url ? { item: url } : {}),
    });
  }

  addBreadcrumb("Ana Sayfa", `${origin}/`);

  if (ssr.deptHref) {
    addBreadcrumb(ssr.deptTitle, `${origin}${ssr.deptHref}`);
  }

  if (originalRow) {
    const kategoriYolu = originalRow.kategori_yolu as string[] | undefined;
    if (Array.isArray(kategoriYolu) && kategoriYolu.length > 1) {
      // Skip first element (dept duplicate), start from index 1
      // Use canonical dept URL for category/subcategory (no ?tip= filter params, no invented category paths)
      for (let i = 1; i < kategoriYolu.length; i++) {
        const trimmed = String(kategoriYolu[i]).trim();
        if (!trimmed) continue;
        // Use canonical dept URL as the category URL (indexable, no filter params)
        addBreadcrumb(trimmed, `${origin}${ssr.deptHref}`);
      }
    } else {
      // Fallback: urun_kategori / urun_alt_kategori (no kategori_yolu array)
      const urunKategori = originalRow.urun_kategori as string | undefined;
      if (urunKategori) {
        const trimmed = String(urunKategori).trim();
        if (trimmed && trimmed.toLowerCase() !== ssr.deptTitle.toLowerCase()) {
          // Use canonical dept URL (no ?tip= filter params)
          addBreadcrumb(trimmed, `${origin}${ssr.deptHref}`);
        }
      }
      const urunAltKategori = originalRow.urun_alt_kategori as string | undefined;
      if (urunAltKategori) {
        const trimmed = String(urunAltKategori).trim();
        if (trimmed) {
          // Use canonical dept URL (no ?tip= filter params)
          addBreadcrumb(trimmed, `${origin}${ssr.deptHref}`);
        }
      }
    }
  } else {
    for (const b of ssr.breadcrumbs) {
      if (b.name && b.name !== ssr.deptTitle && b.name !== "Ana Sayfa") {
        const url = b.href ? `${origin}${b.href}` : undefined;
        if (url) addBreadcrumb(b.name, url);
      }
    }
  }

  // Use the REAL canonical URL from ssr (not regenerated)
  addBreadcrumb(ssr.name, ssr.canonical);

  return breadcrumbs;
}

/** PLP — Google için statik iç link listesi */
export async function getDeptCrawlLinks(
  dept: ShopDeptSlug,
  limit = 120,
): Promise<{ href: string; label: string }[]> {
  let rows = await loadDeptCatalogRows(dept);
  if (!Array.isArray(rows)) return [];

  if (dept === "yikama") {
    rows = sortYikamaCatalogRows(
      rows.filter((row) => row && resolveShopDept(row) === dept),
    );
  }

  const out: { href: string; label: string }[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (out.length >= limit) break;
    if (!row || resolveShopDept(row) !== dept) continue;
    if (!isIndexableProductRow(row)) continue;
    const name = String(row.name || "").trim();
    const slug = catalogUrlSlug(row);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    out.push({
      href: `/shop/${dept}/${encodeURIComponent(slug)}`,
      label: feedTitle(row) || name,
    });
  }

  return out;
}

function brandSlugKey(value: string): string {
  return slugifyTr(value);
}

/** Marka hub — JS grid yüklenmeden ürün URL'leri. */
export async function getBrandCrawlLinks(
  brandSlug: string,
  limit = 180,
  langPrefix: "" | "/en" = "",
): Promise<{ href: string; label: string }[]> {
  const want = brandSlugKey(brandSlug);
  if (!want) return [];
  const facet = brandSlugKey(brandHubFacet(brandSlug));
  const out: { href: string; label: string }[] = [];
  const seen = new Set<string>();

  for (const dept of SHOP_DEPT_SLUGS) {
    if (out.length >= limit) break;
    const rows = await loadDeptCatalogRows(dept);
    for (const row of rows) {
      if (out.length >= limit) break;
      if (!row || !isIndexableProductRow(row)) continue;
      const rowDept = resolveShopDept(row);
      if (!rowDept || !isShopDeptSlug(rowDept)) continue;
      const brandKey = brandSlugKey(String(row.brand || ""));
      const canonKey = brandSlugKey(brandSlugFromName(String(row.brand || "")));
      const matches =
        brandKey === want ||
        canonKey === want ||
        brandKey === facet ||
        (facet.length >= 4 && brandKey.startsWith(`${facet}-`));
      if (!matches) continue;
      const slug = catalogUrlSlug(row);
      const href = `${langPrefix}/shop/${rowDept}/${encodeURIComponent(slug)}`;
      if (!slug || seen.has(href)) continue;
      seen.add(href);
      const name = String(row.name || "").trim();
      out.push({ href, label: feedTitle(row) || name });
    }
  }
  return out;
}

export function isIndexableProductRow(row: CatalogRow): boolean {
  const name = String(row.name || "").trim();
  if (!name) return false;
  if (isBarDesignShopProduct(row) || isSiteHiddenProduct(row)) return false;
  const dept = resolveShopDept(row);
  if (!dept || !isShopDeptSlug(dept)) return false;
  if (!catalogUrlSlug(row)) return false;
  if (isQuoteOnlyProduct(row)) return false;
  return resolveMerchantPriceTry(row) > 0;
}

export { isQuoteOnlyProduct };
