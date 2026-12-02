"use client";

import { useLayoutEffect } from "react";
import { mountEqShopChromeLayout } from "@/lib/shop/sync-shop-chrome";

/** Legacy eq-dept-plp.js body class + data-eq-dept attribute */
export default function ShopBodyClass({
  className,
  dataDept,
}: {
  className: string;
  dataDept?: string;
}) {
  /* PDP: filtre kolonu bos olunca nav.js gizliyor; ilk boyamada da gizli olsun (CLS) */
  const allClasses = /(^|\s)eq-pdp-page(\s|$)/.test(className) ? className + " eq-filter-aside-empty" : className;
  useLayoutEffect(() => {
    const prevDept = document.body.getAttribute("data-eq-dept");
    const classes = allClasses.split(/\s+/).filter(Boolean);
    for (const c of classes) document.body.classList.add(c);
    if (dataDept) document.body.setAttribute("data-eq-dept", dataDept);
    else document.body.removeAttribute("data-eq-dept");

    const mountFooter = () => {
      try {
        window.__eqMountMarketFooter?.();
      } catch (_) {}
    };
    mountFooter();
    const t = window.setTimeout(mountFooter, 400);

    try {
      window.equstoSyncContactFab?.();
      window.eqSyncMobileChrome?.();
    } catch (_) {}

    const unmountChrome = mountEqShopChromeLayout();

    return () => {
      window.clearTimeout(t);
      unmountChrome();
      for (const c of classes) document.body.classList.remove(c);
      if (prevDept) document.body.setAttribute("data-eq-dept", prevDept);
      else document.body.removeAttribute("data-eq-dept");
    };
  }, [allClasses, dataDept]);

  /* Sinif hidrasyon beklemeden, HTML ayristirilirken eklensin: gec gelen body sinifi buyuk layout kaymasina yol aciyordu */
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: `(function(){try{var b=document.body;if(b)b.classList.add.apply(b.classList,${JSON.stringify(allClasses.split(/\s+/).filter(Boolean))});}catch(e){}})();`,
      }}
    />
  );
}

declare global {
  interface Window {
    __eqMountMarketFooter?: () => void;
    equstoSyncContactFab?: () => void;
    eqSyncMobileChrome?: () => void;
  }
}
