import { ECOM_ASSET_V, SHOP_ASSET_V } from "@/lib/shop/assets";

const v = SHOP_ASSET_V;
const ecomV = ECOM_ASSET_V;

/** İlk boya öncesi hero ızgarası — body sınıfları / theme.css gelmeden PFOS görseli tam genişlikte görünmesin */
export const HOME_CRITICAL_CSS = `
:root{--eq-home-hero-visual-aspect:4/3}
body.eq-shop.eq-home .right-col .eq-home-hero-mount>section.hero.eq-home-hero-ads{display:grid;grid-template-columns:repeat(3,1fr);overflow:hidden}
.eq-home-hero-seo{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
body.eq-shop.eq-home .right-col section.hero.eq-home-hero-ads .hero-card{position:relative;height:auto;min-height:0;max-height:none;overflow:hidden;box-sizing:border-box;display:flex;flex-direction:column}
body.eq-shop.eq-home .right-col section.hero.eq-home-hero-ads .hero-card-visual{position:relative;width:100%;aspect-ratio:var(--eq-home-hero-visual-aspect);flex:0 0 auto;overflow:hidden}
body.eq-shop.eq-home .right-col section.hero.eq-home-hero-ads .hero-card-img--pfos-cover,body.eq-shop.eq-home .right-col section.hero.eq-home-hero-ads .hero-card-img--bar-combo,body.eq-shop.eq-home .right-col section.hero.eq-home-hero-ads .hero-card-img--yer-bufe{position:absolute;inset:0;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;object-fit:contain;object-position:center center}
body.eq-shop.eq-home .right-col section.hero.eq-home-hero-ads .hero-card-img--bar-combo,body.eq-shop.eq-home .right-col section.hero.eq-home-hero-ads .hero-card-img--yer-bufe{position:absolute;inset:0;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;object-fit:contain;object-position:center center}
@media(max-width:768px){body.eq-shop.eq-home .right-col .eq-home-hero-mount>section.hero.eq-home-hero-ads{grid-template-columns:1fr}}
#eq-shop-chrome-root{min-height:179px}
@media(min-width:769px){#eq-shop-chrome-root{min-height:140px}}
@media(min-width:769px) and (max-width:849px){#eq-shop-chrome-root header.hdr{min-height:100px}}
@media(min-width:850px) and (max-width:1049px){#eq-shop-chrome-root{min-height:153px}#eq-shop-chrome-root header.hdr{min-height:113px}}
@media(min-width:1050px){#eq-shop-chrome-root{min-height:104px}}
body.eq-home #eq-home-hero-mount[aria-busy="true"]{min-height:calc(3*(0.7*min(100vw,1500px) + 120px) - 40px)}
@media(min-width:769px){body.eq-home #eq-home-hero-mount[aria-busy="true"]{min-height:calc(0.19*min(100vw,1500px) + 170px)}}
body.eq-home #eq-home-cafemarkt-mount[aria-busy="true"]{min-height:calc(1110px + 0.4375*100vw)}
@media(min-width:641px) and (max-width:1100px){body.eq-home #eq-home-cafemarkt-mount[aria-busy="true"]{min-height:calc(620px + 0.34*100vw)}}
@media(min-width:1101px){body.eq-home #eq-home-cafemarkt-mount[aria-busy="true"]{min-height:calc(554px + 0.369*min(100vw,1500px))}}
`.trim();

export const HOME_BODY_CLASS = "eq-shop eq-home eq-home-mutbex eq-home-decor";

export const HOME_EXTRA_STYLES = [
  `/eq-home-equsto.css?v=${v}&m=20261217-yeni-strip`,
  `/eq-home-decor.css?v=${v}&m=20261202-slider-cls-fix`,
  `/eq-home-cafemarkt.css?v=${v}`,
  /* eq-home-reserve.css: HOME_CRITICAL_CSS içine taşındı (render-blocking istek azaltıldı) */
  /* contact.css: ShopStyles zaten (daha sonra, wa-guest sürümüyle) yüklüyor — çift istek kaldırıldı */
];

export const HOME_SCRIPTS = [
  `/eq-price-display.js?v=${ecomV}`,
  `/eq-home-vitrin.js?v=${v}`,
  `/eq-category-overrides.js?v=${v}`,
  `/eq-vendor-sanitize.js?v=${v}`,
  `/eq-display-terminology.js?v=${v}`,
  `/eq-dept-tips.js?v=${v}&m=20260924-kahve-filtre`,
  `/pfos-rule-engine.js`,
  `/eq-product-compare.js`,
  `/eq-vitrin-config.js?v=${v}&m=20261217-home-click`,
  `/eq-shop-catalog-bootstrap.js?v=${ecomV}&m=20261217-home-click`,
  `/eq-home-mutbex.js?v=${ecomV}&m=20261217-home-click`,
  `/eq-product-card-tint.js?v=${v}`,
  `/eq-analytics.js`,
];

export const PFOS_EXTRA_STYLES = [`/eq-pfos-wizard.css?v=${v}`];

export const PFOS_SCRIPTS = [
  `/eq-dim-mm.js?v=${v}`,
  `/eq-display-terminology.js?v=${v}`,
  `/eq-pfos-i18n.js?v=${v}`,
  `/eq-pfos-programmatic-seo.js`,
  `/pfos-wizard-schema.js?v=${v}`,
  `/pfos-template-api.js?v=${v}`,
  `/pfos-rule-engine.js`,
  `/equsto-pricing-core.js`,
  `/pfos-pricing.js`,
  `/pfos-calc-engine.js`,
  `/pfos-wizard-bootstrap.js?v=${v}`,
  `/pfos-location.js`,
  `/pfos-teklif-ui.js`,
  `/pfos-teklif-excel.js`,
  `/equsto-adres-national.js`,
  `/pfos-wizard.js?v=${v}`,
  `/eq-analytics.js`,
];

export const LOGIN_SCRIPTS = [`/auth-social.js?v=${v}`, `/theme.js?v=${v}&m=20261225-etbis`];

export const IMT300_SCRIPTS = [`/eq-youtube-embed.js`];

export const BAR_MODULE_SCRIPTS = [`/eq-dim-mm.js?v=${v}`, `/eq-bar-module.js?v=${v}`];

export const BAR_DESIGN_SCRIPTS = [`/eq-bar-design.js?v=${v}`, `/eq-analytics.js`];

export const ADMIN_SCRIPTS = [`/admin-app.js?v=${v}`];

export const PRODUCT_SCRIPTS = [
  `/eq-price-display.js?v=${ecomV}`,
  `/eq-display-terminology.js?v=${v}`,
  `/eq-shop-catalog-bootstrap.js?v=${ecomV}`,
  `/eq-filter-column.js?v=${v}`,
  `/eq-category-shell.js?v=${ecomV}&m=20261111-quote-wa-cta`,
];
