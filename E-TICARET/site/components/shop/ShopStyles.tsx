import { ECOM_ASSET_V, SHOP_ASSET_V } from "@/lib/shop/assets";

/** Legacy vitrin CSS — eq-shop sayfaları */
export default function ShopStyles({ variant = "plp" }: { variant?: "plp" | "product" | "cart" | "search" | "pfos" | "home" }) {
  const v = SHOP_ASSET_V;
  const pdpCssV = ECOM_ASSET_V;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-css-tags */}
      <link rel="stylesheet" href={`/theme.css?v=${v}&m=20261129-logo-align`} />
      {variant !== "pfos" && variant !== "search" ? (
        /* eslint-disable-next-line @next/next/no-css-tags */
        <link rel="stylesheet" href={`/eq-home-equsto.css?v=${v}&m=20260918-seo-paths`} />
      ) : null}
      {/* eslint-disable-next-line @next/next/no-css-tags */}
      <link rel="stylesheet" href={`/contact.css?v=${pdpCssV}&m=20261111-wa-guest`} />
      {variant === "plp" || variant === "search" ? (
        /* eslint-disable-next-line @next/next/no-css-tags */
        <>
          <link rel="stylesheet" href={`/eq-dept-plp.css?v=${v}&m=20261203-cls-reserve`} />
          <link rel="stylesheet" href={`/eq-dept-plp-filter-mob.css?v=${v}&m=20260919-tools-row`} />
        </>
      ) : null}
      {variant === "product" ? (
        <>
          {/* eslint-disable-next-line @next/next/no-css-tags */}
          <link rel="stylesheet" href={`/eq-home-equsto.css?v=${v}&m=20260918-seo-paths`} />
          {/* eslint-disable-next-line @next/next/no-css-tags */}
          <link rel="stylesheet" href={`/eq-product-page.css?v=${pdpCssV}&m=20261203-hero-min`} />
          {/* eslint-disable-next-line @next/next/no-css-tags */}
          <link rel="stylesheet" href={`/eq-cart.css?v=${pdpCssV}`} />
        </>
      ) : null}
      {variant === "cart" ? (
        /* eslint-disable-next-line @next/next/no-css-tags */
        <link rel="stylesheet" href={`/eq-cart.css?v=${pdpCssV}`} />
      ) : null}
      {/* Site geneli mobil katman — en son yüklensin */}
      {/* eslint-disable-next-line @next/next/no-css-tags */}
      <link rel="stylesheet" href={`/eq-mobile.css?v=${v}&m=20261129-logo-align`} />
    </>
  );
}
