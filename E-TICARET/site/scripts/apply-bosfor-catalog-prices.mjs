/**
 * BOSFOR CATALOG 2025-1 → mevcut Bosfor satırları.
 *
 * Kullanıcı: %55 iskonto (satış = listenin %45'i), sonra bu tutara %5 iskonto.
 * Liste EURO, kur TCMB efektif satış, üzerine KDV %20. Havale indirimi yok.
 *
 * Katalogda olmayan kodlara fiyat uydurulmaz.
 *
 *   node scripts/apply-bosfor-catalog-prices.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchTcmbEurRate } from "./fetch-tcmb-kur.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPT = path.join(ROOT, "public/data/dept");
const KDV = 20;
const SATIS_ORAN = 0.45;
const EKSTRA_ISKONTO = 0.05;

/** Katalog liste EURO. Anahtar: sku/model, nokta ve tire yok. */
const LISTE = {
  UBL190: 280,
  UBL250: 370,
  UBL400: 520,
  UBL500: 560,
  UBL600: 600,
  UBL190C: 450,
  UBL250C: 570,
  UBL400C: 720,
  UKM12: 1253,
  UKM22M: 1679,
  UKM22T: 1679,
  UKM32M: 1955,
  UKM32T: 1955,
  UKM12P: 1679,
  UKM22PM: 2484,
  UKM22PT: 2484,
  UKM32PM: 2840,
  UKM32PT: 2840,
  UKM42PTA: 7866,
  UKM42PT: 7279,
  UKM130PT: 20010,
  UKMS22M: 2507,
  UKMS22T: 2507,
  UKMS32M: 2898,
  UKMS32T: 2898,
  UKMS22PM: 3208,
  UKMS22PT: 3208,
  UKMS32PM: 3565,
  UKMS32PT: 3565,
  UKMS22PMY: 4209,
  UKMS22PTY: 4209,
  UKMS32PMY: 4565,
  UKMS32PTY: 4565,
  UKMS42PTA: 8729,
  UKMS42PT: 8004,
  UKMO32: 1541,
  UKMO32P: 2047,
  UKM32PTS: 7935,
  UKM42PTS: 12696,
  UKM130PTS: 23805,
  UHM5M: 869,
  UHM10M: 1045,
  UHM15M: 1254,
  UHM25M: 1408,
  UHM10T: 1045,
  UHM15T: 1254,
  UHM25T: 1408,
  UHM35M: 1606,
  UHM50M: 2508,
  UHM100M: 3663,
  UHM35T: 1606,
  UHM50T: 2508,
  UHM100T: 3663,
  UHMK5M: 1045,
  UHMK10M: 1254,
  UHMK15M: 1540,
  UHMK25M: 1738,
  UHMK10T: 1254,
  UHMK15T: 1540,
  UHMK25T: 1738,
  UHMK35M: 2002,
  UHMK50M: 2970,
  UHMK100M: 4268,
  UHMK35T: 2002,
  UHMK50T: 2970,
  UHMK100T: 4268,
  USH10M: 2783,
  USH10T: 2783,
  USH15M: 3311,
  USH15T: 3311,
  USH25M: 4708,
  USH25: 4708,
  USH35: 4873,
  USH25T: 6270,
  USH35T: 6611,
  USH50T: 12177,
  USH100T: 19426,
  USH10PM: 3795,
  USH10PT: 3795,
  USH15PM: 4433,
  USH15PT: 4433,
  USH25PM: 5698,
  USH25PT: 5698,
  UPM20T2: 3487,
  UPM30T2: 4323,
  UPM40T3: 5401,
  UPM60T3: 5709,
  UPM10M: 2783,
  UPM20M: 4180,
  UPM30M: 5016,
  UPM40M: 6094,
  UPM60M: 6446,
  UHA30: 1397,
  UHA40: 1606,
  UHA30Y: 1397,
  UHA40Y: 1606,
  UEK01: 2024,
  UEK02T: 2442,
  USD: 605,
  UZK02: 2376,
  UZK01: 2783,
  USO: 815,
  UZK20: 3487,
  UZK50: 4180,
  UPS10: 2024,
  UPS25: 2585,
  UPS35: 2926,
  UPS50: 5709,
  UPS10T: 2024,
  UPS25T: 2585,
  UPS35T: 2926,
  UPS50T: 5709,
  UPS10F: 2585,
  UPS25F: 3201,
  UPS35F: 3487,
  UPS10FT: 2585,
  UPS25FT: 3201,
  UPS35FT: 3487,
  UPS50F: 6402,
  UPS50FT: 6402,
  USD01: 1463,
  USD02: 1639,
};

/** Site kodu katalog kodundan bir harf farklı; ürün adı aynı makineyi söylüyor. */
const ALIAS = {
  UKMO32M: "UKMO32",
  UKMO32PM: "UKMO32P",
};

function norm(s) {
  return String(s || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function listeOf(row) {
  const keys = [row.sku, row.model, row.marka_urun_kodu];
  for (const k of keys) {
    const n = norm(k);
    if (LISTE[n] > 0) return { key: n, liste: LISTE[n], alias: false };
    if (ALIAS[n] && LISTE[ALIAS[n]] > 0) {
      return { key: ALIAS[n], liste: LISTE[ALIAS[n]], alias: true, site: n };
    }
  }
  return null;
}

function fmtTry(n) {
  return `₺${Math.round(Number(n)).toLocaleString("tr-TR")},00`;
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function isBosfor(row) {
  return /bosfor/i.test(
    `${row.brand || ""} ${row.marka_kodu || ""} ${row.id || ""}`,
  );
}

function priceBlock(row, px) {
  return [
    row.name,
    "",
    `Ürün kodu: ${row.sku || row.model}`,
    `Liste fiyatı (EUR): ${px.liste}`,
    `%55 iskonto → ${px.bayiEur} EUR (listenin %45'i)`,
    `%5 iskonto → satış EUR: ${px.satisEur}`,
    `Kur (EUR/TRY): ${px.kur}`,
    `Equsto satış (KDV hariç): ${fmtTry(px.netTl)}`,
    `Equsto satış (KDV dahil): ${fmtTry(px.fiyatTl)}`,
    "Kaynak: BOSFOR CATALOG 2025-1",
  ].join("\n");
}

const rate = await fetchTcmbEurRate();
const kur = rate.rate;
console.log("[bosfor] kur", rate);

const report = { updated: [], skipped: [], locked: [] };

for (const file of fs.readdirSync(DEPT)) {
  if (!file.endsWith(".json") || file.includes("_items")) continue;
  const fp = path.join(DEPT, file);
  const rows = JSON.parse(fs.readFileSync(fp, "utf8"));
  if (!Array.isArray(rows)) continue;
  let dirty = false;
  for (const row of rows) {
    if (!isBosfor(row)) continue;
    const hit = listeOf(row);
    if (!hit) {
      report.skipped.push({
        sku: row.sku,
        name: row.name,
        file,
        fiyat_tl: row.fiyat_tl,
      });
      continue;
    }
    if (row.fiyat_kilit) {
      report.locked.push({ sku: row.sku, file });
      continue;
    }
    const bayiEur = round2(hit.liste * SATIS_ORAN);
    const satisEur = round2(bayiEur * (1 - EKSTRA_ISKONTO));
    const netTl = Math.round(satisEur * kur);
    const fiyatTl = Math.round(netTl * (1 + KDV / 100));
    const px = { liste: hit.liste, bayiEur, satisEur, kur, netTl, fiyatTl };
    const old = Number(row.fiyat_tl) || 0;
    row.liste_fiyati_eur = hit.liste;
    row.satis_fiyati_eur = satisEur;
    row.satis_eur_indirimli = satisEur;
    row.iskonto_oran = 55;
    row.ekstra_iskonto_oran = 5;
    row.satis_oran = SATIS_ORAN * (1 - EKSTRA_ISKONTO);
    row.kur_eur_try = kur;
    row.kdv_oran = KDV;
    row.fiyat_tl_net = netTl;
    row.fiyat_tl = fiyatTl;
    delete row.fiyat_havale_tl;
    delete row.havale_iskonto_oran;
    row.price = `${fmtTry(fiyatTl)} KDV dahil`;
    row.para_birimi = "EUR";
    row.fiyat_kaynak = "bosfor-catalog-2025-1";
    row.kaynak_fiyat_listesi = "BOSFOR CATALOG 2025-1";
    row.fiyat_bekleniyor = false;
    row.specs = priceBlock(row, px);
    dirty = true;
    report.updated.push({
      sku: row.sku,
      file,
      liste: hit.liste,
      satisEur,
      old,
      fiyatTl,
      alias: hit.alias ? hit.site : "",
    });
  }
  if (dirty) {
    const raw = fs.readFileSync(fp, "utf8").replace(/^\uFEFF/, "");
    const pretty = raw.startsWith("[\n") || raw.startsWith("[\r\n");
    const body = pretty ? `${JSON.stringify(rows, null, 2)}\n` : `${JSON.stringify(rows)}\n`;
    fs.writeFileSync(fp, body);
  }
}

const outDir = path.join(ROOT, "scripts/data/bosfor");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  path.join(outDir, "apply-report.json"),
  JSON.stringify({ at: new Date().toISOString(), kur: rate, ...report }, null, 2),
);
console.log(
  "[bosfor] updated",
  report.updated.length,
  "skipped",
  report.skipped.length,
  "locked",
  report.locked.length,
);
for (const s of report.skipped) console.log("SKIP", s.sku, s.name);
