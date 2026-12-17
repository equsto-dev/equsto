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
  cleanDescription,
  feedTitle,
  getSiteOrigin,
  isQuoteOnlyProduct,
  resolveMerchantPriceTry,
} from "@/lib/google-merchant-feed";
import {
  collectGmcPhotoRels,
  expandOfferImageUrlList,
} from "@/lib/gmc-additional-images";
import { extractTechnicalDetails } from "@/lib/feed-product-details";
import { sortYikamaCatalogRows } from "@/lib/shop/yikama-plp-order";
import { resolveShopDept } from "./category-dept";
import { brandHubFacet } from "./brand-hub";
import { isBarDesignShopProduct } from "@/lib/shop/bar-design-exclusive";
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
  const primary =
    (await readJsonFile<CatalogRow[]>(dataRel("dept", `${fileDept}.json`))) || [];
  if (!Array.isArray(primary)) return [];
  if (urlDept !== "tezgah") return primary;

  const dolap =
    (await readJsonFile<CatalogRow[]>(dataRel("dept", "dolap.json"))) || [];
  if (!Array.isArray(dolap) || !dolap.length) return primary;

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
      if (!row || isBarDesignShopProduct(row) || resolveShopDept(row) !== urlDept) continue;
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
      if (!row || isBarDesignShopProduct(row) || resolveShopDept(row) !== urlDept) continue;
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
      if (!row || isBarDesignShopProduct(row)) continue;
      const rowDept = resolveShopDept(row);
      if (!rowDept || !isShopDeptSlug(rowDept) || rowDept !== urlDept) continue;
      if (matchEkipRow(row, slug)) return { row, dept: urlDept };
    }
  }

  for (const slug of slugCandidates) {
    if (!ekipRows) break;
    for (const row of ekipRows) {
      if (!row || isBarDesignShopProduct(row)) continue;
      const rowDept = resolveShopDept(row);
      if (!rowDept || !isShopDeptSlug(rowDept)) continue;
      if (matchEkipRow(row, slug)) return { row, dept: rowDept };
    }
  }

  return null;
}

/** Client boot — tek ürün satırı (FOUC önleme, anında E-PDP render). */
export function rowToPdpClientSeed(row: CatalogRow, dept: ShopDeptSlug): CatalogRow {
  const out = decodeCatalogRowText({ ...row });
  if (!out.dept) out.dept = dept;
  if (typeof out.sku === "string") out.sku = publicCatalogCode(out.sku);
  if (typeof out.equsto_kod === "string") out.equsto_kod = publicCatalogCode(out.equsto_kod);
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
  
  const productDetails = extractTechnicalDetails(row);
  const description = decodeHtmlEntities(cleanDescription(row, productDetails, 1800));
  const canonical = `${origin}${prefix}/shop/${dept}/${encodeURIComponent(slug)}`;
  const priceTry = resolveMerchantPriceTry(row);
  const specs = catalogSpecLines(row);
  const faq = catalogFaq(row, priceTry, prefix === "/en");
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
    breadcrumbs.push({ name: brand, href: `${prefix}/shop/marka/${brand.toLowerCase().replace(/ /g, '-')}` });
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

function catalogSpecLines(row: CatalogRow): string[] {
  const raw = Array.isArray(row.teknik_ozellikler) ? row.teknik_ozellikler : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of raw) {
    const text = decodeHtmlEntities(String(line || "")).replace(/\s+/g, " ").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= 24) break;
  }
  return out;
}

function catalogFaq(row: CatalogRow, priceTry: number, isEn: boolean): PdpFaqItem[] {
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
  const code = publicCatalogCode(String(row.model || row.sku || "")).trim();
  if (!isEn && out.length && priceTry > 0 && code) {
    const price = priceTry.toLocaleString("tr-TR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    out.push({
      q: `${code} fiyatı ne kadar?`,
      a: `Equsto satış fiyatı KDV dahil ₺${price}. Fiyat katalog güncellemesiyle değişebilir; güncel tutar bu ürün sayfasındadır.`,
    });
  }
  return out;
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
      const matches =
        brandKey === want ||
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
  if (isBarDesignShopProduct(row)) return false;
  const dept = resolveShopDept(row);
  if (!dept || !isShopDeptSlug(dept)) return false;
  if (!catalogUrlSlug(row)) return false;
  if (isQuoteOnlyProduct(row)) return false;
  return resolveMerchantPriceTry(row) > 0;
}

export { isQuoteOnlyProduct };
