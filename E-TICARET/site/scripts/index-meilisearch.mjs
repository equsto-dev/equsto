/**
 * public/data/dept/*.json → Meilisearch indeks (MEILISEARCH_INDEX, varsayılan equsto_products)
 *   npm run search:index
 *
 * Gerekli: MEILISEARCH_HOST + MEILISEARCH_MASTER_KEY (.env.local)
 * Yerel: docker compose -f docker-compose.meilisearch.yml up -d
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Meilisearch } from "meilisearch";
import "./load-env.mjs";
import { printMeiliConnectionHint } from "./lib/meili-error-hint.mjs";
import { isBarDesignShopProduct } from "./lib/bar-design-shop-exclude.mjs";
import { isSiteHiddenProduct } from "./lib/site-hidden-product.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPT_DIR = path.join(ROOT, "public/data/dept");
const INDEX = process.env.MEILISEARCH_INDEX?.trim() || "equsto_products";

const host = process.env.MEILISEARCH_HOST?.trim();
const key = process.env.MEILISEARCH_MASTER_KEY?.trim();

if (!host || !key) {
  const miss = [];
  if (!host) miss.push("MEILISEARCH_HOST (boş — yerel: http://127.0.0.1:7700, Hetzner: http://meilisearch:7700)");
  if (!key) miss.push("MEILISEARCH_MASTER_KEY");
  console.error("[search:index] Eksik env alanları:\n  - " + miss.join("\n  - "));
  console.error("Dosya: .env.local veya .env.production  |  bkz. docs/MEILISEARCH.md");
  process.exit(1);
}

function foldTr(s) {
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

function slugify(s) {
  return foldTr(s)
    .replace(/[/\\]+/g, "-")
    .replace(/[^a-z0-9+\-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .substring(0, 100);
}

/** Meilisearch id: yalnız a-z A-Z 0-9 - _ */
function meiliId(raw) {
  return String(raw || "")
    .replace(/[/\\]+/g, "-")
    .replace(/[^a-zA-Z0-9\-_+]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 500);
}

function productSlug(row) {
  const urlSlug = String(row.url_slug || "").trim().toLowerCase();
  if (urlSlug) return urlSlug;
  const rawSku = String(row.sku || "").trim();
  if (/^KEF25-/i.test(rawSku)) return slugify(rawSku.replace(/^KEF25-/i, ""));
  const id = String(row.id || "").trim();
  if (id) return id.toLowerCase();
  const b = slugify(row.brand);
  const n = slugify(row.name);
  return (b ? `${b}-` : "") + n;
}

function docId(row, dept) {
  if (row.id) return meiliId(row.id);
  const sku = row.sku || row.model;
  if (sku) return meiliId(`${dept}__${sku}`);
  return meiliId(`${dept}__${productSlug(row)}`);
}

function firstImage(row) {
  const imgs = row.images;
  if (!Array.isArray(imgs) || !imgs[0]) return "";
  return String(imgs[0]).replace(/\\/g, "/");
}


function isIzgaraAccessory(name, category) {
  const n = foldTr(name || "");
  const cat = foldTr(category || "");
  if (/istif raf|izgara tabl|4 izgara tab|raf.*izgara tab/.test(n)) return true;
  if (/istif-raf/.test(cat) && /izgara tab|izgara tabl/.test(n)) return true;
  return false;
}

function isKuzineWithFirin(name, category) {
  const n = foldTr(name || "");
  const cat = foldTr(category || "");
  if (
    /gazli-firinli-kuzine|gazli-firinli-kuziler|elektrikli-kuzine|900-seri-kuzine|gazli-firinli-ve-setustu-gazli-ocak/.test(
      cat,
    )
  ) {
    return true;
  }
  if (/kuzine firinli|firinli kuzine|firinli gazli|buyuk firinli/.test(n)) return true;
  if (/kuzine/.test(n) && /firinli/.test(n)) return true;
  return false;
}

/** lib/category-search-hints.ts ile senkron — dept geneli ipucu yok. */
function categorySearchHints(dept, category, name) {
  const hints = [];
  const cat = foldTr(category);
  const n = foldTr(name || "");

  if (
    /izgar|salamander|charbroil|char-broil/.test(cat) ||
    (/izgar|salamander/.test(n) && !isIzgaraAccessory(name, category))
  ) {
    hints.push("izgara", "izgaralar");
  }
  if (
    (/firin|kombi|konveksiyon|bakertop|cheftop|pizza-firin/.test(cat) ||
      /firin|kombi firin|konveksiyon/.test(n)) &&
    !isKuzineWithFirin(name, category)
  ) {
    hints.push("firin", "konveksiyonlu", "kombi");
  }
  if (/ocak|kuzin|gazli-firinli-kuzine|900-seri-kuzine/.test(cat) || /ocak|kuzine/.test(n)) {
    hints.push("ocak", "kuzine");
  }
  if (/induksiyon|enduksiyon/.test(cat) || /induksiyon|enduksiyon/.test(n)) {
    hints.push("induksiyonlu", "enduksiyonlu", "induksiyon", "enduksiyon", "ocak");
  }
  if (/fritoz/.test(cat) || /fritoz/.test(n)) hints.push("fritoz");
  if (/buzdolab|sogutma|derin-dondur|sok-dondur/.test(cat)) hints.push("buzdolabi", "sogutma");
  if (/kahve|espresso|cay|barista/.test(cat)) hints.push("kahve", "espresso", "cay");
  if (/bulasik|yikama/.test(cat)) hints.push("bulasik", "yikama");
  if (/blender|mikser|dograma/.test(cat) || /blender|mikser/.test(n)) {
    hints.push("blender", "mikser");
  }
  return [...new Set(hints)].filter(Boolean).join(" ");
}

function searchHints(dept, category, name) {
  return categorySearchHints(dept, category, name);
}

function parseTrAmountForIndex(raw) {
  const cleaned = String(raw || "")
    .replace(/₺/g, "")
    .replace(/\+?\s*KDV.*/gi, "")
    .replace(/KDV\s*dahil/gi, "")
    .trim()
    .replace(/\.(?=\d{3}(\D|$))/g, "")
    .replace(",", ".");
  const n = parseFloat(cleaned);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

function resolveKdvDahilTlForIndex(row) {
  const fiyatTl = Number(row.fiyat_tl);
  if (Number.isFinite(fiyatTl) && fiyatTl > 0) return Math.round(fiyatTl * 100) / 100;
  const full = String(row.price || "");
  const dahil = full.match(/K\s*D\s*V\s*[Dd]ahil[^\d]*([\d.,]+)/i);
  if (dahil) {
    const v = parseTrAmountForIndex(dahil[1]);
    if (v > 0) return v;
  }
  const line0 = full.split("\n")[0] || "";
  if (/\+?\s*K\s*D\s*V/i.test(line0)) {
    const net = parseTrAmountForIndex(line0);
    if (net > 0) return Math.round(net * 1.2 * 100) / 100;
  }
  if (/KDV\s*dahil/i.test(line0)) return parseTrAmountForIndex(line0);
  return parseTrAmountForIndex(line0);
}

function formatPriceDisplayForIndex(row) {
  if (row.fiyat_bekleniyor || /teklif\s+için/i.test(String(row.price || ""))) {
    return "Teklif için iletişim";
  }
  const n = resolveKdvDahilTlForIndex(row);
  if (!(n > 0)) return String(row.price || "").split("\n")[0].slice(0, 120);
  return `₺${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
}

function rowToDoc(row, deptFallback) {
  const name = String(row.name || "").trim();
  if (!name) return null;
  const dept = String(row.dept || deptFallback || "").trim();
  if (!dept) return null;
  const slug = productSlug(row);
  const id = docId(row, dept);
  const category = String(row.category || "").trim();
  const kategoriYolu = [
    row.urun_kategori,
    row.urun_alt_kategori,
    row.alt_kategori_1,
    row.alt_kategori_2,
  ].filter(Boolean);

  return {
    id,
    slug,
    name,
    brand: String(row.brand || "").trim(),
    kaynak: String(row.kaynak || row.kaynak_fiyat_listesi || "").trim(),
    category,
    dept,
    model: String(row.model || row.sku || "").trim(),
    sku: String(row.sku || "").trim(),
    equsto_kod: String(row.equsto_kod || "").trim(),
    marka_kodu: String(row.marka_kodu || "").trim(),
    marka_urun_kodu: String(row.marka_urun_kodu || "").trim(),
    kategori_yolu: kategoriYolu,
    price: String(row.price || "").split("\n")[0].slice(0, 120),
    fiyat_tl: Number(row.fiyat_tl) > 0 ? Number(row.fiyat_tl) : null,
    fiyat_bekleniyor: row.fiyat_bekleniyor ? 1 : 0,
    price_display: formatPriceDisplayForIndex(row),
    liste_fiyati_eur: Number(row.liste_fiyati_eur) || null,
    satis_eur_indirimli: Number(row.satis_eur_indirimli) || null,
    iskonto_oran: Number(row.iskonto_oran) || null,
    image: firstImage(row),
    url: `/shop/${dept}/${slug}`,
    search_hints: searchHints(dept, category, name),
    specs: [
      String(row.specs || ""),
      Array.isArray(row.keywords) ? row.keywords.join(" ") : "",
      String(row.aciklama || ""),
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 4000),
  };
}

/** Canlı katalog: vitrin ile aynı — ekipmanlar.json, yoksa dept. Arşiv kullanılmaz. */
function loadCatalogRows() {
  const docs = [];
  const seen = new Set();
  const ekipPath = path.join(ROOT, "var/catalog/ekipmanlar.json");
  const ekipLegacy = path.join(ROOT, "public/data/ekipmanlar.json");

  function pushRow(row, deptFallback) {
    if (isBarDesignShopProduct(row) || isSiteHiddenProduct(row)) return;
    const doc = rowToDoc(row, deptFallback);
    if (!doc || seen.has(doc.id)) return;
    seen.add(doc.id);
    docs.push(doc);
  }

  if (fs.existsSync(ekipPath)) {
    const rows = JSON.parse(fs.readFileSync(ekipPath, "utf8"));
    if (Array.isArray(rows) && rows.length) {
      for (const row of rows) pushRow(row, "");
      console.log("[search:index] kaynak: var/catalog/ekipmanlar.json");
      return docs;
    }
  }

  if (fs.existsSync(ekipLegacy)) {
    const rows = JSON.parse(fs.readFileSync(ekipLegacy, "utf8"));
    if (Array.isArray(rows) && rows.length) {
      for (const row of rows) pushRow(row, "");
      console.log("[search:index] kaynak: public/data/ekipmanlar.json (legacy)");
      return docs;
    }
  }

  if (!fs.existsSync(DEPT_DIR)) {
    console.warn("[search:index] dept klasörü yok:", DEPT_DIR);
    return docs;
  }
  for (const file of fs.readdirSync(DEPT_DIR)) {
    if (!file.endsWith(".json")) continue;
    const dept = file.replace(/\.json$/, "");
    const rows = JSON.parse(fs.readFileSync(path.join(DEPT_DIR, file), "utf8"));
    if (!Array.isArray(rows)) continue;
    for (const row of rows) pushRow(row, dept);
  }
  console.log("[search:index] kaynak: public/data/dept/*.json");
  return docs;
}

async function main() {
  const client = new Meilisearch({ host, apiKey: key });
  try {
    await client.health();
  } catch (e) {
    const msg = e?.message || e;
    console.error("[search:index] Meilisearch erişilemiyor:", host, msg);
    printMeiliConnectionHint(host, msg);
    process.exit(1);
  }

  const documents = loadCatalogRows();
  if (!documents.length) {
    console.error("[search:index] 0 belge — dept JSON boş mu?");
    process.exit(1);
  }

  const index = client.index(INDEX);
  try {
    await client.createIndex(INDEX, { primaryKey: "id" });
  } catch {
    /* zaten var */
  }

  await index.updateSettings({
    searchableAttributes: [
      "equsto_kod",
      "marka_kodu",
      "marka_urun_kodu",
      "name",
      "category",
      "brand",
      "model",
      "sku",
      "kategori_yolu",
      "search_hints",
      "dept",
    ],
    rankingRules: ["words", "typo", "proximity", "attribute", "sort", "exactness"],
    typoTolerance: {
      minWordSizeForTypos: {
        oneTypo: 6,
        twoTypos: 10,
      },
    },
    synonyms: {
      esp: ["wmf", "kahve", "espresso", "cay"],
      espresso: ["wmf", "kahve", "kahve makinesi"],
      buzdolab: ["buzdolabi"],
      buzdolap: ["buzdolabi"],
      ozti: ["oztiryakiler"],
      kroom: ["brema"],
      izgara: ["izgaralar", "ızgara"],
      izgaralar: ["izgara", "ızgara"],
      "ızgara": ["izgara", "izgaralar"],
      firin: ["firinlar", "konveksiyonlu"],
      firinlar: ["firin", "konveksiyonlu"],
      kombi: ["konveksiyonlu", "firin"],
      konveksiyon: ["konveksiyonlu", "firin"],
      induksiyonlu: ["enduksiyonlu", "enduksiyon"],
      enduksiyonlu: ["induksiyonlu", "induksiyon"],
      induksiyon: ["enduksiyon"],
      enduksiyon: ["induksiyon"],
    },
    displayedAttributes: [
      "id",
      "slug",
      "name",
      "brand",
      "dept",
      "category",
      "model",
      "sku",
      "equsto_kod",
      "marka_kodu",
      "marka_urun_kodu",
      "kategori_yolu",
      "price",
      "price_display",
      "fiyat_tl",
      "fiyat_bekleniyor",
      "liste_fiyati_eur",
      "satis_eur_indirimli",
      "iskonto_oran",
      "image",
      "url",
      "search_hints",
    ],
    filterableAttributes: [
      "dept",
      "brand",
      "category",
      "kaynak",
      "equsto_kod",
      "marka_kodu",
    ],
    sortableAttributes: ["name", "brand"],
  });

  const del = await index.deleteAllDocuments();
  console.log("[search:index] eski belgeler siliniyor, task", del.taskUid);
  const delDone = await client.tasks.waitForTask(del.taskUid, {
    timeout: 600_000,
    interval: 2_000,
  });
  if (delDone.status === "failed") {
    console.error("[search:index] silme hatası:", delDone.error?.message || delDone);
    process.exit(1);
  }

  const task = await index.addDocuments(documents);
  console.log("[search:index] task", task.taskUid, "→", documents.length, "belge");

  const finished = await client.tasks.waitForTask(task.taskUid, {
    timeout: 600_000,
    interval: 2_000,
  });
  if (finished.status === "failed") {
    console.error("[search:index] indeksleme hatası:", finished.error?.message || finished);
    process.exit(1);
  }

  const stats = await index.getStats();
  console.log(
    "[search:index] tamam —",
    stats.numberOfDocuments,
    "belge,",
    host,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
