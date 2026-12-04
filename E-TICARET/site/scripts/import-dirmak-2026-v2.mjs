#!/usr/bin/env node
/**
 * Dirmak Fiyat Listesi 2026 V2 → vitrin kataloğu (eski Dirmak ürünleri tamamen değiştirilir).
 *
 * Fiyat: liste € × (1 − iskonto) × (1 + kâr) → €(2 hane) × TCMB EUR efektif satış → net TL (tam sayı) × 1,20 KDV (tam sayı).
 * Günlük kur cron'u (reprice-all-from-tcmb-kur.mjs) `satis_eur_indirimli` alanından TL'yi yeniler.
 *
 *   node scripts/import-dirmak-2026-v2.mjs --dry-run
 *   node scripts/import-dirmak-2026-v2.mjs --iskonto=60 --kar=10
 *   EQUSTO_EUR_TRY=55.17 node scripts/import-dirmak-2026-v2.mjs      (kuru elle sabitle)
 *
 * Sonrasında: node scripts/rebuild-ekipmanlar-from-dept.mjs && npm run legacy-pdp:build
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchTcmbEurRate } from "./fetch-tcmb-kur.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPT_DIR = path.join(ROOT, "public/data/dept");
const DATA_DIR = path.join(ROOT, "scripts/data/dirmak");
const KATALOG = path.join(DATA_DIR, "dirmak-2026-v2-katalog.json");
const SNAPSHOT = path.join(DATA_DIR, "eski-dirmak-urunler-snapshot.json");
const REPORT_BASE = path.join(DATA_DIR, "fiyat-farki-raporu-2026-v2");
const EXTRA_REDIRECTS = path.join(ROOT, "public/data/gsc-extra-pdp-redirects.json");
const LEGACY_REDIRECTS = path.join(ROOT, "public/data/legacy-pdp-redirects.json");
const PRODUCTS_EN = path.join(ROOT, "public/data/i18n/products-en-by-id.json");
const IMG_ROOT = path.join(ROOT, "public");

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => {
  const a = args.find((x) => x.startsWith(`${n}=`));
  return a ? Number(a.split("=")[1]) : d;
};
const DRY = flag("--dry-run");
const ISKONTO = opt("--iskonto", 60);
const KAR = opt("--kar", 10);
const KDV = Number(process.env.EQUSTO_KDV_ORAN || "20");
const BRAND = "Dirmak";
const KAYNAK = "dirmak-2026-v2-pdf";
const BRAND_PAGE = "/shop/marka/dirmak";

const tcmb = await fetchTcmbEurRate();
const KUR = Number(process.env.EQUSTO_EUR_TRY) > 0 ? Number(process.env.EQUSTO_EUR_TRY) : Number(tcmb.rate);
if (!(KUR > 0)) throw new Error("kur alınamadı");
if (tcmb.fallback && !process.env.EQUSTO_EUR_TRY && !flag("--allow-fallback")) {
  console.error("TCMB fallback kur; --allow-fallback veya EQUSTO_EUR_TRY olmadan durdu");
  process.exit(2);
}

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const fmtTry = (n) => `₺${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")},00`;
const fmtEur = (n) =>
  `€ ${n.toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!,))/g, ".")}`;
const foldTr = (s) =>
  String(s || "")
    .toLocaleLowerCase("tr")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/ı/g, "i");
const skuSlug = (sku) =>
  foldTr(sku)
    .replace(/\./g, "-")
    .replace(/[^a-z0-9+\-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
const toSku = (kod) =>
  kod
    .trim()
    .toUpperCase()
    .replace(/\+/g, " PLUS")
    .replace(/[\s\-]+/g, ".");

function priceFromList(listEur) {
  const satisEur = round2(listEur * (1 - ISKONTO / 100) * (1 + KAR / 100));
  const net = Math.round(satisEur * KUR);
  const brut = Math.round(net * (1 + KDV / 100));
  return { satisEur, net, brut };
}

function readDept(name) {
  const p = path.join(DEPT_DIR, `${name}.json`);
  const raw = fs.readFileSync(p, "utf8");
  return { p, raw, rows: JSON.parse(raw) };
}
function writeDept({ p, raw }, rows) {
  const pretty = raw.startsWith("[\n");
  fs.writeFileSync(p, `${pretty ? JSON.stringify(rows, null, 2) : JSON.stringify(rows)}\n`, "utf8");
}

const isDirmak = (r) =>
  String(r?.brand || "").toLowerCase() === "dirmak" || String(r?.oem_brand || "").toLowerCase() === "dirmak";

const katalog = JSON.parse(fs.readFileSync(KATALOG, "utf8"));
const depts = { hazirlik: readDept("hazirlik"), servis: readDept("servis"), pisirme: readDept("pisirme") };

/* ---- eski Dirmak ürünleri (ilk çalıştırmada snapshot'a alınır) ---- */
let oldRows = [];
for (const d of Object.values(depts)) oldRows.push(...d.rows.filter((r) => isDirmak(r) && r.fiyat_kaynak !== KAYNAK));
let snapshot;
if (oldRows.length) {
  snapshot = oldRows.map((r) => ({
    id: r.id,
    dept: r.dept,
    sku: r.sku,
    name: r.name,
    fiyat_tl: r.fiyat_tl,
    price: r.price,
    kaynak: r.fiyat_kaynak || r.kaynak_fiyat_listesi,
    image: Array.isArray(r.images) ? r.images[0] : r.image || "",
  }));
  if (!DRY) fs.writeFileSync(SNAPSHOT, `${JSON.stringify(snapshot, null, 1)}\n`, "utf8");
} else if (fs.existsSync(SNAPSHOT)) {
  snapshot = JSON.parse(fs.readFileSync(SNAPSHOT, "utf8"));
  console.log("[dirmak] sitede eski Dirmak satırı yok; snapshot kullanılıyor:", snapshot.length);
} else {
  snapshot = [];
}

/* ---- yeni satırlar ---- */
const DEPT_META = {
  hazirlik: { urun_kategori: "Hazırlık", alt1: "hazirlik" },
  servis: { urun_kategori: "Servis", alt1: "servis" },
  pisirme: { urun_kategori: "Pişirme", alt1: "pisirme" },
};
const VOLT_RE = /\d{3}V\/\dP\/50(?:-60)?\s?Hz/i;

function featureText(desc) {
  return desc
    .replace(VOLT_RE, "")
    .replace(/,\s*,/g, ",")
    .replace(/^[\s,]+|[\s,]+$/g, "");
}

function buildRow(u) {
  const sku = toSku(u.kod);
  const slug = skuSlug(sku);
  const { satisEur, net, brut } = priceFromList(u.liste_eur);
  const feat = featureText(u.aciklama);

  let name = `${BRAND} ${u.kod} ${u.tip}`;
  const short = (t) =>
    t
      .replace(/Paslanmaz Çelik Gövde/g, "Paslanmaz Çelik")
      .replace(/İki Yöne Dönebilen Kazan/g, "Çift Yönlü Kazan")
      .replace(/Dokunmatik (Ekran )?Kontrol Panelli/g, "Dokunmatik Panelli")
      .replace(/Asansör Sistemli/g, "Asansörlü")
      .replace(/Kaldır Devirli, 160-220 cm Devirme Yüksekliği/g, "Kaldır Devirli")
      .replace(/Tek Bant Uzunluğu (\d+ mm)/, "Bant Uzunluğu $1")
      .replace(/Bant Genişliği (\d+ mm)/, "Bant $1")
      .replace(/(\d+) - (\d+)(?!\d* g)/, "$1 - $2 g")
      .replace(/Maks\. Ekmek Genişliği (\d+) mm/, "Maks. $1 mm Ekmek");
  const nameFeat = u.seri === "DFM-FIRIN" || u.seri === "D-LOKMA" || u.kod.startsWith("SPARE") || u.kod === "IEKS"
    ? ""
    : short(feat);
  const nameParts = nameFeat.split(", ").filter((x) => x && !name.includes(x));
  if (nameParts.length) name += `, ${nameParts.join(", ")}`;
  if (u.kapasite_l) name += `, ${u.kapasite_l} L`;
  name = name.replace(/\s+/g, " ").replace(/,\s*,/g, ",");

  const volt = (u.volt || u.aciklama.match(VOLT_RE)?.[0] || "").replace(/\s+/g, " ").trim();
  const tech = [`Model: ${u.kod}`];
  if (u.kapasite_l) tech.push(`Hacim: ${u.kapasite_l} L`);
  if (u.un_kg) tech.push(`Un kapasitesi: ${u.un_kg} kg`);
  if (u.kapasite_gr) tech.push(`Kapasite aralığı: ${u.kapasite_gr} g`);
  if (u.bant_mm) tech.push(`Bant genişliği: ${u.bant_mm} mm`);
  if (u.bant_uzunluk_mm) tech.push(`Tek bant uzunluğu: ${u.bant_uzunluk_mm} mm`);
  if (/Paslanmaz Çelik Gövde|Paslanmaz çelik gövde/.test(u.aciklama)) tech.push("Gövde: Paslanmaz çelik");
  else if (/Boyalı Gövde/.test(u.aciklama)) tech.push("Gövde: Boyalı");
  if (volt) tech.push(`Elektrik: ${volt}`);
  if (u.fan_gucu_w) tech.push(`Fan gücü: ${u.fan_gucu_w} W`);
  if (u.max_elektrik_gucu_w) tech.push(`Maks. elektrik gücü: ${u.max_elektrik_gucu_w} W`);
  if (u.elektrik_beslemesi_w) tech.push(`Elektrik beslemesi: ${u.elektrik_beslemesi_w} W`);
  if (u.tepsi_kapasitesi) tech.push(`Tepsi kapasitesi: ${u.tepsi_kapasitesi}`);
  if (u.su_basinci) tech.push(`Su basıncı: ${u.su_basinci}`);
  if (u.su_girisi) tech.push(`Su girişi: ${u.su_girisi}`);
  let olculer;
  let olcuEtiket;
  if (u.olcu_mm) {
    const [g, d, y] = u.olcu_mm.split("x").map(Number);
    olculer = { genislik_mm: g, derinlik_mm: d, yukseklik_mm: y };
    olcuEtiket = `${g}×${d}×${y} mm`;
    tech.push(`Ölçüler: ${g} x ${d} x ${y} mm`);
  }
  if (u.agirlik_kg) tech.push(`Ağırlık: ${u.agirlik_kg} kg`);

  const aciklama = [
    u.tip === feat || u.tip.startsWith(feat) || feat.startsWith(u.tip) || feat.includes(u.tip.split(" ").slice(-2).join(" "))
      ? ""
      : `${u.tip}.`,
    feat ? `${feat.replace(/\.$/, "")}.` : "",
    volt ? `${volt} enerji.` : "",
    u.kapasite_l ? `${u.kapasite_l} litre hazne hacmi.` : "",
    u.un_kg ? `${u.un_kg} kg un kapasitesi.` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const deptMeta = DEPT_META[u.dept];
  const img = u.gorsel;
  const row = {
    id: `dirmak__${slug}`,
    dept: u.dept,
    category: u.dept,
    brand: BRAND,
    name,
    price: `${fmtTry(brut)} KDV dahil`,
    specs: `${name}\nModel: ${u.kod}\nFiyat (KDV dahil): ${fmtTry(brut)}`,
    aciklama,
    description: aciklama,
    sku,
    model: sku,
    images: [img],
    image: img,
    kaynak_fiyat_listesi: KAYNAK,
    fiyat_kaynak: KAYNAK,
    oem_brand: BRAND,
    equsto_kod: `EQ-DIRMAK.${sku}`,
    marka_kodu: "DIRMAK",
    marka_urun_kodu: sku,
    urun_kategori: deptMeta.urun_kategori,
    urun_alt_kategori: deptMeta.urun_kategori,
    alt_kategori_1: deptMeta.alt1,
    alt_kategori_2: deptMeta.urun_kategori,
    kategori_yolu: [deptMeta.urun_kategori, deptMeta.alt1],
    keywords: [BRAND, u.kod, sku, u.seri, u.tip, name],
    teknik_ozellikler: tech,
    ...(olculer ? { olculer, olcu_etiket: olcuEtiket } : {}),
    liste_fiyati_eur: u.liste_eur,
    satis_eur_indirimli: satisEur,
    satis_eur_net: satisEur,
    iskonto_oran: ISKONTO,
    kar_oran: KAR,
    kur_eur_try: KUR,
    kdv_oran: KDV,
    fiyat_tl_net: net,
    fiyat_tl: brut,
    fiyat_bekleniyor: false,
    page: u.sayfa,
    pdf_page: u.sayfa,
  };
  return row;
}

const newRows = katalog.urunler.map(buildRow);
const bySku = new Map();
for (const r of newRows) {
  if (bySku.has(r.sku)) throw new Error(`mükerrer sku: ${r.sku}`);
  bySku.set(r.sku, r);
}

/* slug çakışma kontrolü (diğer markalarla aynı dept) */
const others = new Map();
for (const [dept, d] of Object.entries(depts)) {
  for (const r of d.rows) {
    if (isDirmak(r)) continue;
    const k = `${dept}/${skuSlug(String(r.sku || r.model || ""))}`;
    others.set(k, r.id);
  }
}
for (const r of newRows) {
  const hit = others.get(`${r.dept}/${skuSlug(r.sku)}`);
  if (hit) throw new Error(`slug çakışması ${r.dept}/${skuSlug(r.sku)} ↔ ${hit}`);
}

/* ---- dept dosyalarını güncelle ---- */
const insertedAt = {};
for (const [dept, d] of Object.entries(depts)) {
  const mine = newRows.filter((r) => r.dept === dept);
  const firstOld = d.rows.findIndex(isDirmak);
  const kept = d.rows.filter((r) => !isDirmak(r));
  const at = firstOld >= 0 ? firstOld : kept.length;
  const next = [...kept.slice(0, at), ...mine, ...kept.slice(at)];
  insertedAt[dept] = { removed: d.rows.length - kept.length, added: mine.length };
  if (DRY) continue;
  const appendOnly = firstOld < 0 && d.raw.startsWith("[\n") && /\n\]\n?$/.test(d.raw);
  if (appendOnly) {
    const chunk = mine
      .map((r) =>
        JSON.stringify(r, null, 2)
          .split("\n")
          .map((l) => `  ${l}`)
          .join("\n"),
      )
      .join(",\n");
    fs.writeFileSync(d.p, d.raw.replace(/\n\]\n?$/, `,\n${chunk}\n]\n`), "utf8");
  } else {
    writeDept(d, next);
  }
}

/* ---- fiyat farkı raporu ---- */
const oldBySku = new Map(snapshot.map((o) => [o.sku, o]));
const oldKey = (s) => String(s || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
const oldByKey = new Map(snapshot.map((o) => [oldKey(o.sku), o]));
const matched = [];
const added = [];
for (const r of newRows) {
  const o = oldBySku.get(r.sku) || oldByKey.get(oldKey(r.sku));
  if (o) {
    const diff = r.fiyat_tl - Number(o.fiyat_tl);
    matched.push({
      sku: r.sku,
      kod: r.marka_urun_kodu,
      ad: r.name,
      eski_tl: Number(o.fiyat_tl),
      yeni_tl: r.fiyat_tl,
      fark_tl: diff,
      fark_yuzde: Math.round((diff / Number(o.fiyat_tl)) * 1000) / 10,
      liste_eur: r.liste_fiyati_eur,
      eski_id: o.id,
    });
  } else {
    added.push({ sku: r.sku, ad: r.name, yeni_tl: r.fiyat_tl, liste_eur: r.liste_fiyati_eur });
  }
}
const newKeys = new Set(newRows.map((r) => oldKey(r.sku)));
const removed = snapshot
  .filter((o) => !newKeys.has(oldKey(o.sku)))
  .map((o) => ({ sku: o.sku, ad: o.name, eski_tl: Number(o.fiyat_tl), eski_id: o.id }));

const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const report = {
  olusturuldu: new Date().toISOString(),
  kaynak: "Dirmak Fiyat Listesi 2026 V2.pdf",
  formul: `liste € × ${(1 - ISKONTO / 100).toFixed(2)} × ${(1 + KAR / 100).toFixed(2)} × kur × ${(1 + KDV / 100).toFixed(2)}`,
  iskonto_oran: ISKONTO,
  kar_oran: KAR,
  kur_eur_try: KUR,
  kur_tarihi: tcmb.tcmbDate || null,
  ozet: {
    eski_urun: snapshot.length,
    yeni_urun: newRows.length,
    eslesen: matched.length,
    yeni_eklenen: added.length,
    kaldirilan: removed.length,
    eslesen_ortalama_fark_yuzde:
      matched.length ? Math.round((sum(matched, (m) => m.fark_yuzde) / matched.length) * 10) / 10 : null,
    eslesen_artan: matched.filter((m) => m.fark_tl > 0).length,
    eslesen_azalan: matched.filter((m) => m.fark_tl < 0).length,
    eslesen_esit: matched.filter((m) => m.fark_tl === 0).length,
  },
  eslesen: matched.sort((a, b) => b.fark_yuzde - a.fark_yuzde),
  yeni: added,
  kaldirilan: removed,
};

const tsv = [
  ["durum", "kod/sku", "ad", "eski_tl_kdv_dahil", "yeni_tl_kdv_dahil", "fark_tl", "fark_%", "liste_eur"].join("\t"),
  ...report.eslesen.map((m) =>
    ["DEĞİŞTİ", m.sku, m.ad, m.eski_tl, m.yeni_tl, m.fark_tl, m.fark_yuzde, m.liste_eur].join("\t"),
  ),
  ...report.yeni.map((m) => ["YENİ", m.sku, m.ad, "", m.yeni_tl, "", "", m.liste_eur].join("\t")),
  ...removed.map((m) => ["KALDIRILDI", m.sku, m.ad, m.eski_tl, "", "", "", ""].join("\t")),
].join("\n");

const trNum = (n) => Number(n).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const md = [
  "# Dirmak 2026 V2 — fiyat farkı raporu",
  "",
  `- Formül: ${report.formul} (iskonto %${ISKONTO}, kâr %${KAR}, KDV %${KDV})`,
  `- Kur: 1 EUR = ${KUR} TL (${report.kur_tarihi || "elle"})`,
  `- Eski ürün: ${report.ozet.eski_urun} · Yeni ürün: ${report.ozet.yeni_urun} · Eşleşen: ${report.ozet.eslesen} · Yeni: ${report.ozet.yeni_eklenen} · Kaldırılan: ${report.ozet.kaldirilan}`,
  `- Eşleşenlerde ortalama fark: %${report.ozet.eslesen_ortalama_fark_yuzde} (artan ${report.ozet.eslesen_artan}, azalan ${report.ozet.eslesen_azalan}, aynı ${report.ozet.eslesen_esit})`,
  "",
  "## Eşleşen ürünler (KDV dahil TL)",
  "",
  "| Ürün | Liste € | Eski ₺ | Yeni ₺ | Fark ₺ | Fark % |",
  "|---|---:|---:|---:|---:|---:|",
  ...report.eslesen.map(
    (m) =>
      `| ${m.kod} | ${trNum(m.liste_eur)} | ${trNum(m.eski_tl)} | ${trNum(m.yeni_tl)} | ${trNum(m.fark_tl)} | ${m.fark_yuzde} |`,
  ),
  "",
  "## Yeni eklenen ürünler",
  "",
  "| Ürün | Liste € | Yeni ₺ |",
  "|---|---:|---:|",
  ...report.yeni.map((m) => `| ${m.sku} | ${trNum(m.liste_eur)} | ${trNum(m.yeni_tl)} |`),
  "",
  "## Listeden kalkan (sitedeki eski) ürünler",
  "",
  "| Ürün | Eski ₺ |",
  "|---|---:|",
  ...removed.map((m) => `| ${m.sku} | ${trNum(m.eski_tl)} |`),
  "",
].join("\n");

/* ---- yönlendirmeler (kalkan PDP'ler → marka sayfası) + EN çeviri temizliği + yetim görseller ---- */
const newSlugs = new Set(newRows.map((r) => skuSlug(r.sku)));
const gone = new Set();
const legacy = fs.existsSync(LEGACY_REDIRECTS) ? JSON.parse(fs.readFileSync(LEGACY_REDIRECTS, "utf8")) : null;
const goneSkuSlugs = new Set(removed.map((o) => skuSlug(o.sku)));
const goneDestPaths = new Set();
for (const o of removed) {
  for (const d of ["hazirlik", "servis", "pisirme"]) goneDestPaths.add(`/shop/${d}/${skuSlug(o.sku)}`);
}
const extra = JSON.parse(fs.readFileSync(EXTRA_REDIRECTS, "utf8"));
let redirectsAdded = 0;
function addRedirect(key, dest = BRAND_PAGE) {
  const k = key.toLowerCase();
  if (!k || newSlugs.has(k) || extra.redirects[k] === dest) return;
  extra.redirects[k] = dest;
  redirectsAdded++;
}
const newDeptBySlug = new Map(newRows.map((r) => [skuSlug(r.sku), r.dept]));
for (const o of removed) {
  const sl = skuSlug(o.sku);
  addRedirect(sl);
  addRedirect(`dirmak__${sl}`);
  addRedirect(`dirmak-${sl}`);
}
if (legacy) {
  for (const [k, v] of Object.entries(legacy.redirects)) {
    if (goneDestPaths.has(v) && !newSlugs.has(k)) addRedirect(k);
    const m = v.match(/^\/shop\/([^/]+)\/([^/]+)$/);
    if (m && newDeptBySlug.get(m[2]) === m[1] && k !== m[2]) addRedirect(k, v);
  }
}
for (const o of snapshot) gone.add(o.id);
if (!DRY && redirectsAdded) {
  fs.writeFileSync(EXTRA_REDIRECTS, `${JSON.stringify(extra, null, 2)}\n`, "utf8");
}

let enRemoved = 0;
if (fs.existsSync(PRODUCTS_EN)) {
  const en = JSON.parse(fs.readFileSync(PRODUCTS_EN, "utf8"));
  const raw = fs.readFileSync(PRODUCTS_EN, "utf8");
  for (const id of Object.keys(en.byId || {})) {
    if (id.startsWith("dirmak__")) {
      delete en.byId[id];
      enRemoved++;
    }
  }
  if (typeof en.count === "number") en.count = Object.keys(en.byId).length;
  if (!DRY && enRemoved) {
    const pretty = raw.startsWith("{\n");
    fs.writeFileSync(PRODUCTS_EN, `${pretty ? JSON.stringify(en, null, 2) : JSON.stringify(en)}\n`, "utf8");
  }
}

/* yetim eski Dirmak görselleri: başka satır kullanmıyorsa sil */
const keepImgs = new Set(newRows.map((r) => r.images[0]));
const stillUsed = new Set();
for (const f of fs.readdirSync(DEPT_DIR).filter((x) => x.endsWith(".json") && !x.includes("_items"))) {
  const raw = fs.readFileSync(path.join(DEPT_DIR, f), "utf8");
  for (const o of snapshot) {
    const im = o.image;
    if (im && !stillUsed.has(im) && raw.includes(im)) stillUsed.add(im);
  }
}
let imgDeleted = 0;
for (const o of snapshot) {
  const im = o.image;
  if (!im || keepImgs.has(im) || stillUsed.has(im)) continue;
  const fp = path.join(IMG_ROOT, im);
  if (fs.existsSync(fp)) {
    if (!DRY) fs.unlinkSync(fp);
    imgDeleted++;
  }
}

if (!DRY && snapshot.length) {
  fs.writeFileSync(`${REPORT_BASE}.json`, `${JSON.stringify(report, null, 1)}\n`, "utf8");
  fs.writeFileSync(`${REPORT_BASE}.tsv`, `${tsv}\n`, "utf8");
  fs.writeFileSync(`${REPORT_BASE}.md`, md, "utf8");
}

console.log(
  JSON.stringify(
    {
      dry: DRY,
      kur: KUR,
      tcmbDate: tcmb.tcmbDate,
      iskonto: ISKONTO,
      kar: KAR,
      dept: insertedAt,
      ozet: report.ozet,
      redirectsAdded,
      enRemoved,
      imgDeleted,
    },
    null,
    2,
  ),
);
