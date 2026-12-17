import Link from "next/link";
import { getBrandCrawlLinks } from "@/lib/shop/pdp-server";

type Props = {
  slug: string;
  lang?: "tr" | "en";
};

/** Arama motorları için marka → ürün iç bağlantıları (JS grid yüklenmeden önce). */
export default async function BrandPlpCrawlLinks({ slug, lang = "tr" }: Props) {
  const links = await getBrandCrawlLinks(slug, 180, lang === "en" ? "/en" : "");
  if (!links.length) return null;

  return (
    <nav className="eq-dept-plp-crawl-links eq-sr-only" aria-label="Marka ürün bağlantıları">
      <h2 className="eq-dept-plp-crawl-links__title">Katalog ürünleri</h2>
      <ul className="eq-dept-plp-crawl-links__list">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href}>{l.label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
