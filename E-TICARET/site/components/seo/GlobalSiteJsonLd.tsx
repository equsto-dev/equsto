import { publicAssetUrl } from "@/lib/public-asset-url";
import { getSiteOrigin } from "@/lib/site-origin";

export default function GlobalSiteJsonLd() {
  const origin = getSiteOrigin();

  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        name: "Equsto",
        url: origin,
        logo: publicAssetUrl("/images/equsto-logo.png"),
        description:
          "Equsto; restoran, otel, kafe ve bulut mutfak projeleri için endüstriyel mutfak ekipmanı ve proje planlama platformudur. Öztiryakiler yetkili bayii.",
        legalName: "Equsto Teknoloji Limited",
        email: "info@equsto.com",
        telephone: "+90-554-237-8532",
        address: {
          "@type": "PostalAddress",
          addressLocality: "Istanbul",
          addressRegion: "İstanbul",
          addressCountry: "TR",
        },
        contactPoint: [
          {
            "@type": "ContactPoint",
            contactType: "sales",
            telephone: "+90-554-237-8532",
            email: "info@equsto.com",
            areaServed: ["TR", "AE", "QA", "SA"],
            availableLanguage: ["Turkish", "English"],
          },
        ],
        knowsLanguage: ["tr", "en"],
        brand: [
          "Öztiryakiler",
          "CSA İnox",
          "Iceinox",
          "Empero",
          "Frenox",
          "Ndustrio",
          "Rational",
          "Inoksan",
        ].map((name) => ({ "@type": "Brand", name })),
        subjectOf: [
          { "@type": "WebPage", url: `${origin}/llms.txt`, name: "llms.txt" },
          { "@type": "WebPage", url: `${origin}/projeler`, name: "Referans projeler" },
        ],
        knowsAbout: [
          "Endüstriyel mutfak ekipmanı",
          "Commercial kitchen equipment",
          "Restoran mutfak teklifi",
          "Öztiryakiler bayii",
          "Proje Fabrikası PFOS",
          "Besos Bar Design Studio",
          "Bulut mutfak kurulumu",
          "Steakhouse mutfak",
        ],
        areaServed: [
          { "@type": "Country", name: "Turkey" },
          { "@type": "Country", name: "United Arab Emirates" },
          { "@type": "Country", name: "Qatar" },
          { "@type": "Country", name: "Saudi Arabia" },
        ],
        sameAs: [
          "https://equsto.com/llms.txt",
          "https://equsto.com/hakkimizda",
          "https://equsto.com/pfos",
          "https://equsto.com/besos",
          ...(process.env.NEXT_PUBLIC_EQUSTO_LINKEDIN_URL?.trim()
            ? [process.env.NEXT_PUBLIC_EQUSTO_LINKEDIN_URL.trim()]
            : []),
          ...(process.env.NEXT_PUBLIC_EQUSTO_GBP_URL?.trim()
            ? [process.env.NEXT_PUBLIC_EQUSTO_GBP_URL.trim()]
            : []),
        ],
      },
      {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        url: origin,
        name: "Equsto",
        publisher: { "@id": `${origin}/#organization` },
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${origin}/arama?q={search_term_string}`,
          },
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "Service",
        "@id": `${origin}/#service`,
        name: "Endüstriyel Mutfak & Gastronomi Proje Planlama",
        provider: { "@id": `${origin}/#organization` },
        areaServed: "TR",
        description:
          "Restoran, otel, kafe ve bulut mutfak projeleri için endüstriyel mutfak ekipmanları ve proje planlama. Mr. Equsto ile 5 dakikada teklif.",
        serviceType: "Endüstriyel mutfak ekipmanı ve proje danışmanlığı",
        url: `${origin}/pfos`,
      },
      {
        "@type": "Service",
        "@id": `${origin}/#service-besos`,
        name: "Besos · Bar Design Studio",
        provider: { "@id": `${origin}/#organization` },
        areaServed: "TR",
        description:
          "Modüler kokteyl bar istasyonları, Urban Bar ekipmanları ve IMT300 berrak buz makinesi — Equsto Bar Design Studio.",
        serviceType: "Bar tasarımı ve modüler bar ekipmanı",
        url: `${origin}/besos`,
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}
