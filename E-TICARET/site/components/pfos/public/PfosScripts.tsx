"use client";

import AssetCdnConfigScript from "@/components/shop/AssetCdnConfigScript";
import { ECOM_ASSET_V, SHOP_ASSET_V } from "@/lib/shop/assets";
import { useEffect } from "react";
import Script from "next/script";

const v = SHOP_ASSET_V;

declare global {
  interface Window {
    __eqMountMarketFooter?: () => void;
    eqGo?: (key: string) => void;
    toggleDrawer?: () => void;
    EqustoCart?: { goToCartPage?: () => void; syncBadge?: () => void };
    EQUSTO_LOGO_REFRESH?: () => void;
  }
}

function refreshNavDrawer() {
  window.dispatchEvent(new Event("load"));
}

/** Vitrin scriptleri + kategori çekmecesi — /pfos Next sihirbazı */
export default function PfosScripts() {
  useEffect(() => {
    document.body.classList.add("eq-shop", "eq-pfos-public");
    const mountFooter = () => window.__eqMountMarketFooter?.();
    mountFooter();
    const t1 = window.setTimeout(mountFooter, 400);
    const t2 = window.setTimeout(refreshNavDrawer, 200);
    const t3 = window.setTimeout(refreshNavDrawer, 800);
    const t4 = window.setTimeout(() => window.EQUSTO_LOGO_REFRESH?.(), 100);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
      document.body.classList.remove("eq-shop", "eq-pfos-public");
    };
  }, []);

  return (
    <>
      {/* Body sınıfı hidrasyonu beklemeden eklensin: geç gelince üst krom yeniden dizilip CLS yapıyordu */}
      <script
        dangerouslySetInnerHTML={{
          __html: '(function(){try{document.body.classList.add("eq-shop","eq-pfos-public")}catch(e){}})();',
        }}
      />
      <Script src={`/theme.js?v=${v}&m=20261225-etbis`} strategy="beforeInteractive" />
      <AssetCdnConfigScript />
      <Script src={`/eq-site-urls.js?v=${v}`} strategy="beforeInteractive" />
      <Script
        src={`/eq-i18n.js?v=${v}`}
        strategy="afterInteractive"
        onReady={() => {
          try {
            if (typeof window.__eqRerenderNav === "function") window.__eqRerenderNav();
          } catch (_) {}
        }}
      />
      <Script src={`/eq-pfos-i18n.js?v=${v}`} strategy="afterInteractive" />
      <Script
        src={`/equsto-logo.js?v=${v}`}
        strategy="afterInteractive"
        onReady={() => window.EQUSTO_LOGO_REFRESH?.()}
      />
      <Script src={`/nav.js?v=${v}&m=20261225-etbis`} strategy="afterInteractive" onReady={refreshNavDrawer} />
      <Script src={`/eq-header-search.js?v=${v}`} strategy="afterInteractive" />
      <Script
        src={`/ecom-cart.js?v=${ECOM_ASSET_V}`}
        strategy="afterInteractive"
        onReady={() => window.EqustoCart?.syncBadge?.()}
      />
      <Script src={`/eq-footer.js?v=${v}&m=20261225-etbis`} strategy="afterInteractive" />
      <Script src={`/equsto-member.js?v=${v}`} strategy="lazyOnload" />
      <Script src={`/contact.js?v=${ECOM_ASSET_V}&m=20261219-lead-sepet`} strategy="lazyOnload" />
    </>
  );
}
