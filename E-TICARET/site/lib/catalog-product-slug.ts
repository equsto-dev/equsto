/** Eski Meilisearch indeksi — Türkçe harfler silinerek üretilmiş slug. */
export function legacyMeiliPathSlug(row: Record<string, unknown>): string {
  function slugify(s: string) {
    return String(s || "")
      .toLocaleLowerCase("tr")
      .replace(/[/\\]+/g, "-")
      .replace(/[^a-z0-9+\-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-+|-+$/g, "")
      .substring(0, 100);
  }
  const b = slugify(String(row.brand || ""));
  const n = slugify(String(row.name || ""));
  return (b ? `${b}-` : "") + n;
}

/** Vitrin PDP slug — katalog `id` öncelikli; yoksa marka+ad slug. */
export function foldTr(s: string) {
  return String(s || "")
    .toLocaleLowerCase("tr")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/ı/g, "i")
    .replace(/İ/g, "i");
}

export function slugifyCatalogPart(s: string) {
  return foldTr(s)
    .replace(/[/\\]+/g, "-")
    .replace(/[^a-z0-9+\-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .substring(0, 100);
}

/** Örn. 9805.IM240X.NHC → 9805-im240x-nhc */
export function skuPathSlug(sku: string): string {
  return foldTr(String(sku || "").trim())
    .replace(/\./g, "-")
    .replace(/[^a-z0-9+\-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .substring(0, 80);
}

/** Eski istemci hatası: tr-TR I→ı, [^a-z] ile ı silinir → 9805-m240x-nhc */
export function legacyBrokenSkuPathSlug(sku: string): string {
  return String(sku || "")
    .toLocaleLowerCase("tr")
    .replace(/\./g, "-")
    .replace(/[^a-z0-9+\-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .substring(0, 80);
}

/** URL parametresinden gelen slug'ı canonical slug ile kıyaslamak için normalize eder.
 *  URL'deki %2B (+) bazen boşluk olarak decode edilir; bunu + olarak düzeltir. */
export function normalizeSlug(slug: string): string {
  try {
    slug = decodeURIComponent(String(slug || "").trim());
  } catch {
    slug = String(slug || "").trim();
  }
  return foldTr(slug)
    .replace(/\s+/g, "+")  // URL'de %2B → + decode edilirse boşluk gelir; +'ya çevir
    .replace(/\./g, "-")
    .replace(/[^a-z0-9+\-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .substring(0, 80);
}

function normPathSlug(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/_/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Eski Equsto/Pimak slug → güncel vitrin slug adayları. */
export function pdpSlugAliases(pathSlug: string): string[] {
  const base = normPathSlug(decodeURIComponent(String(pathSlug || "")));
  if (!base) return [];
  const out = new Set<string>([base]);
  const rules: Array<(s: string) => string> = [
    (s) => s.replace(/^equsto-/, "pimak-"),
    (s) => s.replace(/^pimak-/, "equsto-"),
    (s) => s.replace(/^equsto-pimak-/, "equsto-"),
    (s) => s.replace(/^equsto__equsto-pimak-/, "equsto-"),
    (s) => s.replace(/^equsto__equsto-/, "equsto-"),
    (s) => s.replace(/^pimak__pimak-/, "pimak-"),
  ];
  for (const rule of rules) {
    const next = normPathSlug(rule(base));
    if (next) out.add(next);
  }
  return [...out];
}

/** İç katalog öneki adreste ve vitrinde kullanılmaz. */
export function publicCatalogCode(value: string): string {
  return String(value || "").trim().replace(/^KEF25-/i, "");
}

/** Vitrin PDP slug — stok kodu öncelikli (marka öneki yok). */
export function catalogUrlSlug(row: Record<string, unknown>): string {
  /* Ürün adından üretilmiş adres (Pimak ailesi, CSA Inox) — katalogda `url_slug`. */
  const urlSlug = String(row.url_slug || "").trim().toLowerCase();
  if (urlSlug) return urlSlug;
  const sku = publicCatalogCode(
    String(row.sku || row.model || row.urun_kodu || row.stok_no || ""),
  );
  if (sku) {
    const fromSku = skuPathSlug(sku);
    if (fromSku) return fromSku;
  }
  const id = String(row.id || "").trim();
  if (id) {
    const tail = id.includes("__") ? id.split("__").pop() || "" : "";
    if (tail) return tail.toLowerCase();
    return id.toLowerCase();
  }
  const b = slugifyCatalogPart(String(row.brand || ""));
  const n = slugifyCatalogPart(String(row.name || ""));
  return (b ? `${b}-` : "") + n;
}

/** Örn. 79E4.27NMV.00 → 79e4-27nmv-00 */
export function extractProductCodeTail(text: string): string {
  const m = String(text || "").match(
    /([0-9]{2,}[A-Za-z][0-9][\w.-]*\.[\w.]+)(?:\s*)$/i,
  );
  if (!m) return "";
  return m[1].toLowerCase().replace(/\./g, "-");
}

export function matchCatalogRowByPathSlug(
  row: Record<string, unknown>,
  pathSlug: string,
): boolean {
  for (const ps of pdpSlugAliases(pathSlug)) {
    if (matchCatalogRowByPathSlugOne(row, ps)) return true;
  }
  return false;
}

function matchCatalogRowByPathSlugOne(
  row: Record<string, unknown>,
  pathSlug: string,
): boolean {
  const ps = String(pathSlug || "").toLowerCase().replace(/_/g, "-");
  if (!ps) return false;

  /* Ürün adı adresi (`url_slug`) olan satırın tek adresi odur; eski kod/id adresleri eşleşmez. */
  const ownSlug = String(row.url_slug || "").trim().toLowerCase();
  if (ownSlug) return normPathSlug(ownSlug) === normPathSlug(ps);

  const skuSl = skuPathSlug(
    publicCatalogCode(String(row.sku || row.model || row.urun_kodu || row.stok_no || "")),
  );
  if (skuSl && normPathSlug(skuSl) === normPathSlug(ps)) return true;

  const brokenSkuSl = legacyBrokenSkuPathSlug(
    publicCatalogCode(String(row.sku || row.model || row.urun_kodu || row.stok_no || "")),
  );
  if (brokenSkuSl && normPathSlug(brokenSkuSl) === normPathSlug(ps)) return true;

  const id = String(row.id || "").trim().toLowerCase();
  if (id) {
    if (id === ps) return true;
    const idDash = id.replace(/__/g, "-");
    /* Ayraçsız endsWith yasak: vmd06, remta d06'ya düşmesin. */
    if (idDash === ps || ps.endsWith("-" + idDash)) {
      return true;
    }
    const tail = id.includes("__") ? id.split("__").pop() || "" : "";
    if (tail && (tail === ps || ps.endsWith("-" + tail))) {
      return true;
    }
  }

  if (catalogUrlSlug(row) === ps) return true;

  const legacy = legacyMeiliPathSlug(row);
  if (legacy && legacy === ps) return true;

  const code = extractProductCodeTail(ps);
  if (code && id && id.endsWith("__" + code)) return true;

  const specs = String(row.specs || row.aciklama || "");
  const name = String(row.name || "");
  if (code && foldTr(specs + " " + name).includes(code.replace(/-/g, ""))) {
    return true;
  }

  return false;
}

/** Yalnızca güncel ürün adresi. Eski iç kod adresi eşleşmez. */
export function isExactCatalogSlug(
  row: Record<string, unknown>,
  pathSlug: string,
): boolean {
  const ps = normPathSlug(pathSlug);
  if (!ps || /^kef25(-|$)/i.test(ps)) return false;
  return normPathSlug(catalogUrlSlug(row)) === ps;
}
