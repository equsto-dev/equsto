import Script from "next/script";

const ga4 = process.env.NEXT_PUBLIC_GA4_ID?.trim() || "";
/**
 * 2026-12-02: Google Ads (AW-18196463568) kapatıldı. Geri açmak için NEXT_PUBLIC_ENABLE_GOOGLE_ADS=1.
 * Kapalıyken yalnızca GA4 (doğrudan gtag) çalışır.
 */
const adsEnabled = process.env.NEXT_PUBLIC_ENABLE_GOOGLE_ADS === "1";
const adsId = adsEnabled ? process.env.NEXT_PUBLIC_GOOGLE_ADS_ID?.trim() || "" : "";
const labelLead = adsEnabled ? process.env.NEXT_PUBLIC_GOOGLE_ADS_LABEL_LEAD?.trim() || "" : "";
const labelQuote = adsEnabled ? process.env.NEXT_PUBLIC_GOOGLE_ADS_LABEL_QUOTE?.trim() || "" : "";
const labelOrder = adsEnabled ? process.env.NEXT_PUBLIC_GOOGLE_ADS_LABEL_ORDER?.trim() || "" : "";

/** GA4 + Google Ads (gtag) — ID yokken de lead click API + delegasyon yüklenir */
export default function AnalyticsScripts() {
  const config = `
    window.EQUSTO_GA4_ID=${JSON.stringify(ga4)};
    window.EQUSTO_GOOGLE_ADS_ID=${JSON.stringify(adsId)};
    window.EQUSTO_ADS_CONVERSION_LABELS={
      lead: ${JSON.stringify(labelLead)},
      quote: ${JSON.stringify(labelQuote)},
      order: ${JSON.stringify(labelOrder)}
    };
  `;

  return (
    <>
      <Script id="eq-analytics-config" strategy="beforeInteractive">
        {config}
      </Script>
      <Script src="/eq-analytics.js" strategy="afterInteractive" />
    </>
  );
}
