/** KİLİT: public/cdn-asset-urls-KILIT.txt — Faz B CloudFront img src */
import { SHOP_ASSET_V } from "@/lib/shop/assets";

/** docs/s3-upload-manifest.json cdnEnvHint — istemci güvenli (fs yok) */
const DEFAULT_CDN = "https://dqb0g8etbedva.cloudfront.net";

export function publicAssetCdnBase(): string {
  const env = process.env.NEXT_PUBLIC_ASSET_CDN_URL?.trim().replace(/\/$/, "");
  return env || DEFAULT_CDN;
}

function normalizePublicPath(path: string): string {
  const s = String(path || "").trim();
  if (!s || /^https?:\/\//i.test(s)) return s;
  return s.startsWith("/") ? s : `/${s}`;
}

function relFromPublicPath(publicPath: string): string {
  return publicPath.replace(/^\//, "");
}

function encodeRelPath(rel: string): string {
  return rel
    .split("/")
    .map((seg) => (seg ? encodeURIComponent(seg) : ""))
    .join("/");
}

/** EQUSTO 2026 fiyat listesi — site kökü /images/… (Vercel rewrite → CloudFront). */
function isEqustoFiyatListesiPath(publicPath: string): boolean {
  const rel = relFromPublicPath(normalizePublicPath(publicPath));
  return /^images\/catalog\/equsto\/fiyat-listesi\//i.test(rel);
}

/** Pimak katalog yolu → CDN'deki legacy equsto yolu (shop PLP ile uyumlu). */
function resolvePimakCatalogPath(publicPath: string): string {
  const norm = normalizePublicPath(publicPath);
  const rel = relFromPublicPath(norm);
  if (/^images\/catalog\/pimak\/davlumbaz-/i.test(rel)) {
    return norm.replace(/\/catalog\/pimak\//, "/catalog/equsto/");
  }
  if (/^images\/catalog\/pimak\/pimak-/i.test(rel)) {
    return norm.replace(/\/catalog\/pimak\/pimak-/, "/catalog/equsto/equsto-pimak-");
  }
  return norm;
}

/**
 * Ana sayfa vitrin PNG'lerinin CDN'deki WebP kopyaları (aynı görüntü, yeni anahtar).
 * CloudFront eski anahtarları 1 yıl önbellekte tutar ve temizleme yetkisi yoktur;
 * bu yüzden kaynak yolları değişmez, yalnızca CDN adresi buradan yönlendirilir.
 */
const CDN_OPTIMIZED: Record<string, string> = {
  "/images/imt300/imt300-2.png": "/images/imt300/imt300-2-500.webp",
  "/images/pfos/proje-fabrikasi-mutfak-eskiz.png": "/images/pfos/proje-fabrikasi-mutfak-eskiz-o.webp",
  "/images/pfos/proje-fabrikasi-bar-plan-eskiz.png": "/images/pfos/proje-fabrikasi-bar-plan-eskiz-1024.webp",
  "/images/home/hero-bar-cocktailstation.png": "/images/home/hero-bar-cocktailstation-o.webp",
  "/images/home/hero-bar-cocktailstation-cutout.png": "/images/home/hero-bar-cocktailstation-cutout.webp",
  "/images/home/hero-bar-cocktailstation-popcat-white.png": "/images/home/hero-bar-cocktailstation-popcat-white-o.webp",
  "/images/home/hero-yaz-kafe-bar.png": "/images/home/hero-yaz-kafe-bar-o.webp",
  "/images/home/hero-bar-vitrin.png": "/images/home/hero-bar-vitrin-o.webp",
  "/images/home/hero-kafe-pastane-vitrin.png": "/images/home/hero-kafe-pastane-vitrin-o.webp",
  "/images/home/hero-yer-sofrasi-bufe.png": "/images/home/hero-yer-sofrasi-bufe-o.webp",
  /* 2026-12-02: ana sayfa LCP hero + Cafemarkt vitrin görselleri (maks 800–900 px, WebP q82) */
  "/images/pfos/pfos_gorsel-1200.jpeg": "/images/pfos/pfos_gorsel-1200-o.webp",
  "/images/catalog/soguk-oda/soguk-oda-vitrin.png": "/images/catalog/soguk-oda/soguk-oda-vitrin.webp",
  "/images/catalog/ozti/web/ozti-7865-n1-80903-20.jpg": "/images/catalog/ozti/web/ozti-7865-n1-80903-20.webp",
  "/images/catalog/ozti/web/ozti-79e3-37nmv-03-cutout.png": "/images/catalog/ozti/web/ozti-79e3-37nmv-03-cutout.webp",
  "/images/catalog/senox/mutbex/28608.jpg": "/images/catalog/senox/mutbex/28608.webp",
  "/data/prosogutma-market/tiger-wfg/tigerwfgon.png": "/data/prosogutma-market/tiger-wfg/tigerwfgon.webp",
  "/images/catalog/inoksan/web/ino-bym052.jpg": "/images/catalog/inoksan/web/ino-bym052.webp",
  "/images/catalog/electrolux/391065/hero-1.jpg": "/images/catalog/electrolux/391065/hero-1.webp",
  "/images/catalog/ozti/web/ozti-9580-appia-3v.jpg": "/images/catalog/ozti/web/ozti-9580-appia-3v.webp",
  /* 2026-12-03: PageSpeed boyut/sıkıştırma — görüntülenen boyuta yakın, kaynak PNG/JPG'den yeniden üretildi */
  "/images/home/pop-cats/cm-hazirlik-makineleri.png": "/images/home/pop-cats/cm-hazirlik-makineleri.webp",
  "/images/home/pop-cats/cm-soguk-teshir-dolaplari.png": "/images/home/pop-cats/cm-soguk-teshir-dolaplari.webp",
  "/images/home/pop-cats/cm-cay-makineleri.png": "/images/home/pop-cats/cm-cay-makineleri.webp",
  "/images/home/pop-cats/cm-bulasikhane-ekipmanlari.png": "/images/home/pop-cats/cm-bulasikhane-ekipmanlari.webp",
};

export function isCdnPublicPath(publicPath: string): boolean {
  const rel = relFromPublicPath(publicPath);
  if (/^images\//i.test(rel)) return true;
  if (/^data\/caglayan-market\//i.test(rel)) return true;
  if (/^data\/prosogutma-market\//i.test(rel)) return true;
  if (/^data\/vitrum-drawings\//i.test(rel)) return true;
  if (/^data\/advanced-cuisine-clear-ice\//i.test(rel)) return true;
  if (/^data\/electrolux-professional\//i.test(rel)) return true;
  return false;
}

/** /images/… veya tam URL → CloudFront (Faz B) + cache bust */
export function publicAssetUrl(path: string, version = SHOP_ASSET_V): string {
  const norm = resolvePimakCatalogPath(normalizePublicPath(path));
  if (/^https?:\/\//i.test(norm)) {
    const sep = norm.includes("?") ? "&" : "?";
    return `${norm}${sep}v=${version}`;
  }

  let href = norm;
  if (isEqustoFiyatListesiPath(norm)) {
    href = norm;
  } else if (isCdnPublicPath(norm)) {
    href = `${publicAssetCdnBase()}/${encodeRelPath(relFromPublicPath(CDN_OPTIMIZED[norm] ?? norm))}`;
  }

  const sep = href.includes("?") ? "&" : "?";
  return `${href}${sep}v=${version}`;
}
