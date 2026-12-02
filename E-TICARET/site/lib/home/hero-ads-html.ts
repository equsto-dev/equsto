/**
 * Ana sayfa üst üçlü vitrin (hero) — sunucu HTML'i.
 *
 * components/home/HomeHeroAds.tsx ile BİREBİR aynı işaretlemeyi üretir. Amaç: LCP görseli
 * (PFOS kartı) JS/hidrasyon beklemeden ilk HTML'de bulunsun. HomeHeroAdsMount, mount içinde
 * `section.eq-home-hero-ads` varsa React portalını kurmaz (çift içerik olmaz).
 *
 * HomeHeroAds.tsx değişirse bu dosyayı da güncelleyin (kilit: public/home-hero-ads-KILIT.txt).
 */
import { heroPillars } from "@/lib/home-content";
import { publicAssetUrl } from "@/lib/public-asset-url";

type Pillar = (typeof heroPillars)[number];

function esc(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function imgClass(visual: Pillar["visual"]): string {
  if (visual === "pfos") return "hero-card-img hero-card-img--pfos-cover";
  if (visual === "besos") return "hero-card-img hero-card-img--bar-combo";
  return "hero-card-img hero-card-img--yer-bufe";
}

function imgSrc(p: Pillar): string {
  const raw = p.image.startsWith("/") ? p.image : `/images/${p.image.split("/").pop()}`;
  return publicAssetUrl(raw);
}

function cardNo(p: Pillar): string {
  return p.id === "pfos" ? "1" : p.id === "yer" ? "2" : "3";
}

function cardHtml(p: Pillar): string {
  const cardClass = `hero-card hero-card--${p.visual}${p.soon ? " hero-card--soon" : ""}`;
  const n = cardNo(p);
  const alt =
    p.visual === "pfos"
      ? "Proje Fabrikası — endüstriyel mutfak yerleşimi"
      : p.visual === "besos"
        ? "Besos modüler kokteyl istasyonu"
        : "Yer Sofrası — açık büfe ve chafing ekipmanları";
  const eager = true; /* masaüstünde 3 kart da ilk ekranda; yer sofrası lazy iken LCP öğesi olarak işaretleniyordu */

  const img = p.image
    ? `<img class="${imgClass(p.visual)}" src="${esc(imgSrc(p))}" alt="${esc(alt)}" width="${p.imageWidth}" height="${p.imageHeight}" loading="${eager ? "eager" : "lazy"}" decoding="async"${p.visual === "pfos" ? ' fetchpriority="high"' : ""}>`
    : "";
  const shade = p.visual === "pfos" ? '<div class="hero-card-visual__shade hero-card-visual__shade--pfos" aria-hidden="true"></div>' : "";

  let tagline = "";
  if (p.tagline) {
    const sep = '<span class="hero-title-sep" aria-hidden="true"> | </span>';
    if (p.id === "pfos" || p.id === "besos") {
      tagline = `${sep}<em class="hero-title-tagline" data-i18n="home.hero_card${p.id === "pfos" ? "1" : "3"}_tagline">${esc(p.tagline)}</em>`;
    } else {
      tagline = `${sep}<span class="hero-title-tagline" data-i18n="home.hero_card2_tagline">${esc(p.tagline)}</span>`;
    }
  }

  const body =
    `<div class="hero-card-visual hero-card-visual--${p.visual}" aria-hidden="true">${img}${shade}</div>` +
    `<div class="hero-card-body">` +
    `<div class="hero-tag" data-i18n="home.hero_card${n}_tag">${esc(p.tag)}</div>` +
    `<div class="hero-title"><span data-i18n="home.hero_card${n}_title">${esc(p.title)}</span>${tagline}</div>` +
    `<p class="hero-pitch" data-i18n="home.hero_card${n}_pitch">${esc(p.pitch)}</p>` +
    `</div>`;

  if (p.soon || !p.href) {
    return `<div class="${cardClass}" aria-disabled="true">${body}</div>`;
  }
  return `<a href="${esc(p.href)}" class="${cardClass}">${body}</a>`;
}

export function heroAdsHtml(): string {
  return (
    `<section class="hero eq-home-hero-ads" aria-label="Equsto vitrin reklamları" data-i18n-attr="aria-label:home.hero_ads_aria">` +
    heroPillars.map(cardHtml).join("") +
    `</section>`
  );
}

const MOUNT_MARKER = 'id="eq-home-hero-mount" class="eq-home-hero-mount" aria-busy="true">';

/** IndexBodyHtml içindeki hero mount'una sunucu HTML'ini yerleştirir (işaret bulunamazsa değişmeden döner). */
export function injectHeroAds(bodyHtml: string): string {
  const i = bodyHtml.indexOf(MOUNT_MARKER);
  if (i < 0) return bodyHtml;
  const at = i + MOUNT_MARKER.length;
  return bodyHtml.slice(0, at) + heroAdsHtml() + bodyHtml.slice(at);
}
