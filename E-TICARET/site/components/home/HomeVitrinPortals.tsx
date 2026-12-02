"use client";

/** Kilit: public/home-vitrin-KILIT.txt — npm run verify:home-vitrin-kilit */
import { preconnect, preload } from "react-dom";
import { HomeHeroAdsMount } from "@/components/home/HomeHeroAdsMount";
import { HomeMainSliderMount } from "@/components/home/HomeMainSliderMount";
import { HomeCafemarktMount } from "@/components/home/HomeCafemarktMount";
import { heroPillars } from "@/lib/home-content";
import { publicAssetCdnBase, publicAssetUrl } from "@/lib/public-asset-url";

/** Hero portal sonradan eklendiği için LCP görseli ilk HTML'de bulunamıyor; <head> ipucu şart. */
const pfosImage = heroPillars.find((p) => p.visual === "pfos")?.image;

/** Ana sayfa React portalları — üst üçlü vitrin + alt slider + Cafemarkt vitrin */
export function HomeVitrinPortals() {
  preconnect(publicAssetCdnBase());
  if (pfosImage) preload(publicAssetUrl(pfosImage), { as: "image", fetchPriority: "high" });
  return (
    <>
      <HomeHeroAdsMount />
      <HomeMainSliderMount />
      <HomeCafemarktMount />
    </>
  );
}
