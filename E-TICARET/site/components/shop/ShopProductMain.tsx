type ProductSsr = {
  name: string;
  brand: string;
  description: string;
  deptTitle: string;
  deptHref: string;
  image?: string;
  priceTry?: number;
  priceLabel?: string;
  specs?: string[];
  faq?: { q: string; a: string }[];
  breadcrumbs?: { name: string; href?: string }[];
};

type Props = {
  ssr?: ProductSsr | null;
};

function escHtml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * #eq-product-bc ve #eq-product-root içeriğini eq-product-page-inline.js hidrasyondan ÖNCE (beforeInteractive)
 * yeniden yazıyor. React çocukları karşılaştırınca #418 verip tüm ağacı yeniden kuruyordu (büyük CLS + konsol hatası).
 * İçerik dangerouslySetInnerHTML ile opak verilir; sunucu HTML'i değişmez, hidrasyon bu iki düğümün çocuklarına bakmaz.
 */
function breadcrumbHtml(ssr: ProductSsr | null | undefined, deptHref: string): string {
  if (ssr?.breadcrumbs) {
    const n = ssr.breadcrumbs.length;
    return ssr.breadcrumbs
      .map(
        (bc, i) =>
          "<span>" +
          (bc.href ? `<a href="${escHtml(bc.href)}">${escHtml(bc.name)}</a>` : `<span>${escHtml(bc.name)}</span>`) +
          (i < n - 1 ? " › " : "") +
          "</span>",
      )
      .join("");
  }
  const home = '<a href="/" id="eq-product-bc-home" data-i18n="breadcrumb.home">Ana Sayfa</a> › ';
  if (ssr) {
    return `${home}<a href="${escHtml(deptHref)}">${escHtml(ssr.deptTitle)}</a> › <span>${escHtml(ssr.name)}</span>`;
  }
  return `${home}<span data-i18n="pdp.breadcrumb_loading">Yükleniyor…</span>`;
}

const SKELETON_HTML =
  '<div class="eq-pdp-skeleton" aria-hidden="true"><div class="eq-pdp-skeleton__hero">' +
  '<div class="eq-pdp-skeleton__media"></div><div class="eq-pdp-skeleton__copy">' +
  '<div class="eq-pdp-skeleton__line eq-pdp-skeleton__line--sm"></div>' +
  '<div class="eq-pdp-skeleton__line eq-pdp-skeleton__line--lg"></div>' +
  '<div class="eq-pdp-skeleton__line eq-pdp-skeleton__line--md"></div>' +
  '<div class="eq-pdp-skeleton__box"></div>' +
  '<div class="eq-pdp-skeleton__line eq-pdp-skeleton__line--md"></div>' +
  "</div></div></div>";

function mainHtml(ssr: ProductSsr | null | undefined): string {
  let article = "";
  if (ssr) {
    const brand = ssr.brand.trim();
    const title =
      brand && !ssr.name.toLocaleLowerCase("tr-TR").includes(brand.toLocaleLowerCase("tr-TR"))
        ? `${brand} ${ssr.name}`
        : ssr.name;
    const specs = (ssr.specs || []).filter(Boolean);
    const faq = (ssr.faq || []).filter((item) => item?.q && item?.a);
    article =
      '<article class="eq-product-seo-only">' +
      `<h1>${escHtml(title)}</h1>` +
      (brand ? `<p>${escHtml(brand)}</p>` : "") +
      `<p>${escHtml(ssr.description)}</p>` +
      (specs.length
        ? "<h2>Teknik özellikler</h2><ul>" +
          specs.map((line) => `<li>${escHtml(line)}</li>`).join("") +
          "</ul>"
        : "") +
      (faq.length
        ? "<h2>Sık sorulan sorular</h2>" +
          faq
            .map((item) => `<h3>${escHtml(item.q)}</h3><p>${escHtml(item.a)}</p>`)
            .join("")
        : "") +
      (ssr.priceLabel ? `<p>${escHtml(ssr.priceLabel)}</p>` : "") +
      (ssr.priceTry
        ? `<p>₺${escHtml(ssr.priceTry.toLocaleString("tr-TR", { minimumFractionDigits: 2 }))} TL</p>`
        : "") +
      "</article>";
  }
  return article + SKELETON_HTML;
}

export default function ShopProductMain({ ssr }: Props) {
  const deptHref = ssr?.deptHref ?? "/shop";

  return (
    <div className="pg">
      <div className="body">
        <aside
          className="eq-filter-col eq-refine-amazon"
          id="eq-filter-col"
          aria-label="Filtreler"
          data-i18n-attr="aria-label:pdp.filters_aria"
        >
          <nav className="sidebar" id="eq-sidebar" aria-label="Kategoriler" data-i18n-attr="aria-label:pdp.categories_aria" />
          <div className="eq-filter-sec">
            <div className="eq-filter-sec-lbl eq-filter-sec-lbl--markalarimiz" data-i18n="pdp.brands_label">
              Markalarımız
            </div>
            <div id="eq-filter-brands" className="eq-filter-brands" />
          </div>
        </aside>
        <div className="right-col">
          <div
            className="breadcrumb"
            id="eq-product-bc"
            suppressHydrationWarning
            dangerouslySetInnerHTML={{ __html: breadcrumbHtml(ssr, deptHref) }}
          />
          <main
            className="eq-product-main eq-pdp-booting"
            id="eq-product-root"
            suppressHydrationWarning
            dangerouslySetInnerHTML={{ __html: mainHtml(ssr) }}
          />
        </div>
      </div>
      <footer className="footer">
        <div className="refs">
          <span style={{ fontSize: 10, color: "var(--eq-text-muted)" }} data-i18n="footer.b2b_partners">
            B2B · proje · kanal ortaklıkları
          </span>
        </div>
        <div data-i18n="common.manage_cookies">Çerez tercihlerini yönet</div>
      </footer>
    </div>
  );
}
