import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BrandPlpCrawlLinks from "@/components/shop/BrandPlpCrawlLinks";
import BrandHubJsonLd from "@/components/seo/BrandHubJsonLd";
import MarkaHubScripts from "@/components/vitrin/MarkaHubScripts";
import VitrinShell from "@/components/vitrin/VitrinShell";
import { getSiteOrigin } from "@/lib/site-origin";
import { brandHubLabel, getBrandHubMeta } from "@/lib/shop/brand-hub";

/** Kilit: public/marka-plp-facets-KILIT.txt — #eq-marka-plp-facets sol filtre host */

const MARKA_PLP_CSS = `
body.eq-marka-plp .pg{width:1500px;max-width:100%;margin:0 auto;font-size:13px;background:var(--eq-surface);}
body.eq-marka-plp .breadcrumb{padding:10px 20px;font-size:11px;color:var(--eq-text-muted);border-bottom:1px solid var(--eq-border);}
body.eq-marka-plp .body{display:flex;background:var(--eq-surface);}
body.eq-marka-plp .right-col{flex:1;min-width:0;display:flex;flex-direction:column;}
body.eq-marka-plp-shop .eq-cat-tiles{display:none!important;}
body.eq-marka-plp-shop .eq-cat-shell{padding:12px 16px 28px;}
body.eq-marka-plp-shop .eq-cat-hero h1{font-size:20px;}
body.eq-marka-plp-shop .eq-filter-sec--marka-facets{padding:0;border-bottom:none;}
body.eq-marka-plp-shop #eq-marka-plp-facets .eq-cm-facet{border-bottom:1px solid var(--eq-border-soft);}
body.eq-marka-plp-shop #eq-marka-plp-facets .eq-cm-selected{margin:0 0 8px;}
.eq-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;}
@media (max-width:768px){
  body.eq-marka-plp .body{flex-direction:column;}
  body.eq-marka-plp .eq-filter-col.eq-refine-amazon{
    position:fixed!important;left:0;top:0;bottom:0;z-index:1200;
    width:min(300px,88vw)!important;max-width:88vw!important;max-height:none!important;
    transform:translateX(-105%);transition:transform .22s ease;
    overflow-y:auto;-webkit-overflow-scrolling:touch;background:#fff;
    box-shadow:4px 0 24px rgba(0,0,0,.12);
  }
  body.eq-marka-plp.eq-dept-filter-open .eq-filter-col.eq-refine-amazon{transform:translateX(0);}
  body.eq-marka-plp .eq-dept-filter-backdrop{display:none;}
  body.eq-marka-plp.eq-dept-filter-open .eq-dept-filter-backdrop{
    display:block!important;position:fixed;inset:0;z-index:1190;background:rgba(0,30,80,.35);
  }
  body.eq-marka-plp .eq-dept-plp-toolbar--marka{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:8px 10px;padding:12px 0;}
  body.eq-marka-plp .eq-marka-plp-filter-mob{display:inline-flex!important;}
}
`;

function buildMarkaBreadcrumbJsonLd(slug: string, lang: "tr" | "en" = "tr") {
  const origin = getSiteOrigin();
  const label = brandHubLabel(slug);
  const homeName = lang === "en" ? "Home" : "Ana Sayfa";
  const homeUrl = lang === "en" ? `/en` : `/`;
  const brandUrl = lang === "en" ? `/en/shop/marka/${slug}` : `/shop/marka/${slug}`;
  const brandName = brandHubLabel(slug);

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: homeName,
        item: `${getSiteOrigin()}${homeUrl}`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: brandName,
        item: `${getSiteOrigin()}${brandUrl}`,
      },
    ],
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  return buildMarkaMetadata(await params, "tr");
}

export function buildMarkaMetadata(
  params: { slug: string },
  lang: "tr" | "en",
): Metadata {
  const { slug } = params;
  if (slug === "victoria-arduino") notFound();
  const hub = getBrandHubMeta(slug);
  const label = brandHubLabel(slug);
  const origin = getSiteOrigin();
  const trPath = `/shop/marka/${slug}`;
  const enPath = `/en/shop/marka/${slug}`;
  const trUrl = `${origin}${trPath}`;
  const enUrl = `${origin}${enPath}`;
  const path = lang === "en" ? `/en/shop/marka/${slug}` : `/shop/marka/${slug}`;
  const url = `${origin}${path}`;
  const title = hub ? `${hub.displayName} · Equsto` : `${label} · Equsto`;
  const description =
    hub?.description ??
    `${label} endüstriyel mutfak ekipmanları — Equsto katalog, canlı fiyat ve PFOS proje teklifi.`;

  return {
    title,
    description,
    alternates: {
      canonical: url,
      languages: {
        "tr-TR": trUrl,
        "en-US": enUrl,
        tr: trUrl,
        en: enUrl,
      },
    },
    openGraph: {
      title,
      description,
      url,
      type: "website",
      locale: lang === "en" ? "en_US" : "tr_TR",
      siteName: "Equsto",
    },
  };
}

export default async function MarkaSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <MarkaSlugPageInner slug={slug} lang="tr" />;
}

export async function MarkaSlugPageInner({
  slug,
  lang,
}: {
  slug: string;
  lang: "tr" | "en";
}) {
  if (slug === "victoria-arduino") notFound();
  const label = brandHubLabel(slug);
  const homeHref = lang === "en" ? "/en" : "/";
  const breadcrumbJsonLd = buildMarkaBreadcrumbJsonLd(slug, lang);
  return (
    <>
      <BrandHubJsonLd slug={slug} lang={lang} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <VitrinShell bodyClass="eq-shop eq-marka eq-marka-plp" extraCss={MARKA_PLP_CSS}>
        <div className="pg">
          <div className="body">
            <aside className="eq-filter-col eq-refine-amazon" id="eq-filter-col" aria-label="Filtreler">
              <nav className="sidebar" id="eq-sidebar" aria-label="Kategoriler" />
              <div className="eq-filter-sec eq-filter-sec--marka-facets">
                <div id="eq-marka-plp-facets" />
              </div>
              <div className="eq-filter-sec">
                <div className="eq-filter-sec-lbl eq-filter-sec-lbl--markalarimiz">Markalarımız</div>
                <div id="eq-filter-brands" className="eq-filter-brands" />
              </div>
            </aside>
            <div className="eq-dept-filter-backdrop" id="eq-marka-filter-backdrop" aria-hidden="true" />
            <div className="right-col">
              <div className="breadcrumb">
                <a href={homeHref}>Ana Sayfa</a> › <span id="eq-brand-crumb">{label}</span>
              </div>
              <div id="eq-cat-shell" data-cat="marka" data-slug={slug} data-label={label} />
            </div>
          </div>
        </div>
      </VitrinShell>
      <BrandPlpCrawlLinks slug={slug} lang={lang} />
      <MarkaHubScripts />
    </>
  );
}