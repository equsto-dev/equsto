import type { Metadata } from "next";
import Script from "next/script";
import { HomeVitrinPortalsDynamic } from "@/components/home/HomeVitrinPortalsDynamic";
import LegacyVitrinPage from "@/components/vitrin/LegacyVitrinPage";
import { heroPillars } from "@/lib/home-content";
import { injectHeroAds } from "@/lib/home/hero-ads-html";
import { publicAssetUrl } from "@/lib/public-asset-url";
import { SHOP_ASSET_V } from "@/lib/shop/assets";
import { IndexBodyHtml } from "@/lib/vitrin/bodies/index";
import {
  HOME_BODY_CLASS,
  HOME_CRITICAL_CSS,
  HOME_EXTRA_STYLES,
  HOME_SCRIPTS,
} from "@/lib/vitrin/legacy-scripts";

export const metadata: Metadata = {
  title: "Equsto | Endüstriyel Mutfak & Gastronomi Platformu",
  description:
    "Restoran, hotel, cafe ve bulut mutfak projeleri için endüstriyel mutfak ekipmanları. Proje Fabrikası ile anında teklif.",
  alternates: {
    canonical: "https://equsto.com/",
    languages: { tr: "https://equsto.com/", en: "https://equsto.com/en/" },
  },
};

/** Hero kartları (LCP) sunucu HTML'inde — JS beklemeden; bkz. lib/home/hero-ads-html.ts */
const HOME_BODY_HTML = injectHeroAds(IndexBodyHtml);

const PFOS_LCP_IMAGE = heroPillars.find((p) => p.visual === "pfos")?.image;

export default function HomePage() {
  return (
    <>
      {/* LCP görseli hero portalıyla sonradan eklendiği için ilk HTML'de keşfedilemiyor → head'de preload */}
      <link rel="preconnect" href="https://dqb0g8etbedva.cloudfront.net" />
      {PFOS_LCP_IMAGE ? (
        <link rel="preload" as="image" href={publicAssetUrl(PFOS_LCP_IMAGE)} fetchPriority="high" />
      ) : null}
      {/* eslint-disable-next-line @next/next/no-css-tags */}
      <link rel="preload" href={`/theme.css?v=${SHOP_ASSET_V}&m=20261129-logo-align`} as="style" />
      {/* eslint-disable-next-line @next/next/no-css-tags */}
      <link rel="stylesheet" href={`/theme.css?v=${SHOP_ASSET_V}&m=20261129-logo-align`} />
      {/* eslint-disable-next-line @next/next/no-css-tags */}
      <link rel="stylesheet" href={`/eq-mobile.css?v=${SHOP_ASSET_V}&m=20261129-logo-align`} />
      <style id="eq-home-critical-css" dangerouslySetInnerHTML={{ __html: HOME_CRITICAL_CSS }} />
      <Script id="home-body-class-boot" strategy="beforeInteractive">
        {`(function(){try{var p=${JSON.stringify(HOME_BODY_CLASS)}.split(/\\s+/);for(var i=0;i<p.length;i++)if(p[i])document.body.classList.add(p[i]);}catch(e){}})();`}
      </Script>
      <LegacyVitrinPage
        bodyClass={HOME_BODY_CLASS}
        bodyHtml={HOME_BODY_HTML}
        scripts={HOME_SCRIPTS}
        headStyles={HOME_EXTRA_STYLES}
        styleVariant="home"
        portal={<HomeVitrinPortalsDynamic />}
      />
    </>
  );
}
