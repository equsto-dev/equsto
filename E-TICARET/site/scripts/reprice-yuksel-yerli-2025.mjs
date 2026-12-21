#!/usr/bin/env node
/**
 * Yüksel yerli 2025 fiyat yeniden hesaplama (onaylı formül).
 *
 * Soğutucu + dondurucu (katalog sayfa 29–112):
 *   liste × 0.40 × 1.067 × 1.10 × kur × 1.20
 *   (%60 iskonto + %6.7 ÖTV + %10 kar + KDV %20)
 *
 * Diğer Yüksel yerli (raf, araba, thermobox, filtre):
 *   liste × 0.40 × 1.10 × kur × 1.20
 *   (%60 iskonto + %10 kar + KDV %20)
 *
 * Liste EUR PDF'den geri yüklenir; Cafemarkt override alanları temizlenir.
 *
 *   node scripts/reprice-yuksel-yerli-2025.mjs
 *   node scripts/reprice-yuksel-yerli-2025.mjs --dry-run
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fetchTcmbEurRate } from "./fetch-tcmb-kur.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPT_DIR = path.join(ROOT, "public/data/dept");
const YUKSEL_SRC = path.join(ROOT, "public/data/fiyat-listeleri/yuksel/2025-yerli/tum-urunler.json");
const DRY = process.argv.includes("--dry-run");

const KDV = Number(process.env.EQUSTO_KDV_ORAN || "20");
const PAY_FACTOR = 0.4; // satış %40 / %60 iskonto
const KAR = 0.1;
const OTV = 0.067;
const PAGE_OTV_MIN = 29;
const PAGE_OTV_MAX = 112;
const KAYNAK = "yuksel-2025-yerli-pdf";

const tcmb = await fetchTcmbEurRate();
const EUR_TRY =
  Number(process.env.EQUSTO_EUR_TRY) > 0 ? Number(process.env.EQUSTO_EUR_TRY) : tcmb.rate;
if (!(EUR_TRY > 0)) {
  console.error("[yuksel-reprice] TCMB kur alınamadı");
  process.exit(1);
}
if (tcmb.fallback && !process.argv.includes("--allow-fallback")) {
  console.error("[yuksel-reprice] TCMB fallback kur; --allow-fallback olmadan durdu");
  process.exit(2);
}

function fmtTry(n) {
  const parts = Number(n).toFixed(2).split(".");
  const int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${int},${parts[1]}`;
}

function normSku(s) {
  return String(s || "")
    .toUpperCase()
    .replace(/İ/g, "I")
    .replace(/Ğ/g, "G")
    .replace(/Ü/g, "U")
    .replace(/Ş/g, "S")
    .replace(/Ö/g, "O")
    .replace(/Ç/g, "C")
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9-]/g, "");
}

function isYukselYerliRow(row) {
  const kaynak = String(row?.kaynak_fiyat_listesi || row?.kaynak || "");
  const id = String(row?.id || "");
  return kaynak.includes("yuksel-2025-yerli") || id.startsWith("yuksel-endustriyel__");
}

function priceFromList(listEur, withOtv) {
  const list = Number(listEur);
  let netEur = list * PAY_FACTOR;
  if (withOtv) netEur *= 1 + OTV;
  netEur *= 1 + KAR;
  netEur = Math.round(netEur * 100) / 100;
  const netTry = netEur * EUR_TRY;
  const kdvDahil = netTry * (1 + KDV / 100);
  return {
    netEur,
    fiyat_tl_net: Math.round(netTry),
    fiyat_tl: Math.round(kdvDahil),
    price: `₺${fmtTry(Math.round(kdvDahil))} KDV dahil`,
  };
}

function patchSpecs(specs, { listEur, netEur, withOtv, fiyat_tl }) {
  let s = String(specs || "");
  const iskLine = withOtv
    ? `Equsto net (%60 iskonto + %${(OTV * 100).toFixed(1)} ÖTV + %${Math.round(KAR * 100)} kar, EUR): ${netEur.toFixed(2)}`
    : `Equsto net (satış %${Math.round(PAY_FACTOR * 100)} + %${Math.round(KAR * 100)} kar, EUR): ${netEur.toFixed(2)}`;

  if (/Liste fiyatı \(EUR\):/i.test(s)) {
    s = s.replace(/Liste fiyatı \(EUR\):[^\n]*/i, `Liste fiyatı (EUR): ${listEur}`);
  } else if (s) {
    s += `\nListe fiyatı (EUR): ${listEur}`;
  }

  if (/Equsto net \(/i.test(s)) {
    s = s.replace(/Equsto net \([^)]*\):[^\n]*/i, iskLine);
  } else if (s) {
    s += `\n${iskLine}`;
  }

  s = s.replace(
    /Kur: 1 EUR = [\d.]+ TRY(?: \(KDV %\d+\))?/g,
    `Kur: 1 EUR = ${EUR_TRY} TRY (KDV %${KDV})`,
  );
  if (!/Kur: 1 EUR =/i.test(s) && s) {
    s += `\nKur: 1 EUR = ${EUR_TRY} TRY (KDV %${KDV})`;
  }

  if (/KDV dahil:?\s*₺/i.test(s)) {
    s = s.replace(/KDV dahil:?\s*₺[\d.\s]+(?:,\d+)?/i, `KDV dahil: ₺${fmtTry(fiyat_tl)}`);
  }

  // Eski Cafemarkt satırlarını temizle — fiyat PDF formülünden
  s = s
    .split("\n")
    .filter((line) => !/cafemarkt/i.test(line))
    .join("\n");

  return s.replace(/\n{3,}/g, "\n\n").trim();
}

function loadPdfIndex() {
  if (!fs.existsSync(YUKSEL_SRC)) {
    console.error(`[yuksel-reprice] PDF extract yok: ${YUKSEL_SRC}`);
    process.exit(1);
  }
  const rows = JSON.parse(fs.readFileSync(YUKSEL_SRC, "utf8"));
  /** @type {Map<string, { listEur: number, page: number|null, raw: object }>} */
  const bySku = new Map();
  for (const item of rows) {
    const listEur = Number(item.fiyat_euro);
    if (!(listEur > 0)) continue;
    const keys = [item.sku, item.model]
      .map((x) => normSku(x))
      .filter(Boolean);
    const page = item.page != null ? Number(item.page) : null;
    for (const k of keys) {
      if (!bySku.has(k)) bySku.set(k, { listEur, page, raw: item });
    }
  }
  return { rows: rows.length, bySku };
}

function applyRow(row, pdf) {
  const skuKeys = [row.sku, row.model, String(row.id || "").replace(/^yuksel-endustriyel__/, "")]
    .map((x) => normSku(x))
    .filter(Boolean);

  let hit = null;
  for (const k of skuKeys) {
    if (pdf.bySku.has(k)) {
      hit = pdf.bySku.get(k);
      break;
    }
  }
  if (!hit) return { changed: false, reason: "no-pdf" };

  const page = hit.page != null ? hit.page : row.pdf_page != null ? Number(row.pdf_page) : row.page != null ? Number(row.page) : null;
  const withOtv = page != null && page >= PAGE_OTV_MIN && page <= PAGE_OTV_MAX;
  const px = priceFromList(hit.listEur, withOtv);

  const before = {
    liste: row.liste_fiyati_eur,
    fiyat_tl: row.fiyat_tl,
    net: row.satis_eur_net,
  };

  row.liste_fiyati_eur = hit.listEur;
  row.satis_eur_net = px.netEur;
  row.satis_eur_indirimli = px.netEur;
  row.fiyat_tl_net = px.fiyat_tl_net;
  row.fiyat_tl = px.fiyat_tl;
  row.price = px.price;
  row.iskonto_oran = Math.round((1 - PAY_FACTOR) * 100); // 60
  row.kar_oran = Math.round(KAR * 100);
  if (withOtv) row.otv_oran = OTV * 100;
  else delete row.otv_oran;
  row.kaynak_fiyat_listesi = KAYNAK;
  row.fiyat_kaynak = KAYNAK;
  if (page != null) {
    row.page = page;
    row.pdf_page = page;
  }

  // Cafemarkt override'larını kaldır — vitrin PDF formülünü kullansın
  delete row.cafemarkt_fiyat_kdv_dahil;
  delete row.cafemarkt_fiyat_equsto_kdv_dahil;
  delete row.cafemarkt_indirim_oran;
  delete row.cafemarkt_url;

  row.specs = patchSpecs(row.specs, {
    listEur: hit.listEur,
    netEur: px.netEur,
    withOtv,
    fiyat_tl: px.fiyat_tl,
  });

  const changed =
    Number(before.liste) !== hit.listEur ||
    Number(before.fiyat_tl) !== px.fiyat_tl ||
    Number(before.net) !== px.netEur;

  return { changed, withOtv, listEur: hit.listEur, fiyat_tl: px.fiyat_tl, page };
}

function main() {
  const pdf = loadPdfIndex();
  console.log(
    `[yuksel-reprice] PDF ${pdf.rows} kalem, kur ${EUR_TRY}, sayfa ${PAGE_OTV_MIN}–${PAGE_OTV_MAX} → ÖTV’li formül`,
  );

  const deptFiles = fs.readdirSync(DEPT_DIR).filter((f) => f.endsWith(".json"));
  let touched = 0;
  let changed = 0;
  let otvN = 0;
  let genN = 0;
  let missing = 0;
  const samples = [];

  for (const file of deptFiles) {
    const fp = path.join(DEPT_DIR, file);
    const rows = JSON.parse(fs.readFileSync(fp, "utf8"));
    if (!Array.isArray(rows)) continue;
    let fileChanged = false;
    for (const row of rows) {
      if (!isYukselYerliRow(row)) continue;
      touched++;
      const res = applyRow(row, pdf);
      if (res.reason === "no-pdf") {
        missing++;
        continue;
      }
      if (res.withOtv) otvN++;
      else genN++;
      if (res.changed) {
        changed++;
        fileChanged = true;
        if (samples.length < 12 || /TT-3N70/i.test(String(row.sku))) {
          samples.push({
            dept: file,
            sku: row.sku,
            page: res.page,
            listEur: res.listEur,
            fiyat_tl: res.fiyat_tl,
            otv: res.withOtv,
          });
        }
      }
    }
    if (fileChanged && !DRY) {
      fs.writeFileSync(fp, JSON.stringify(rows), "utf8");
      console.log(`[yuksel-reprice] yazıldı ${file}`);
    }
  }

  console.log(
    `[yuksel-reprice] satır=${touched} değişen=${changed} ÖTV’li=${otvN} genelA=${genN} pdf-yok=${missing}${DRY ? " (dry-run)" : ""}`,
  );
  for (const s of samples.sort((a, b) => String(a.sku).localeCompare(String(b.sku)))) {
    console.log(
      `  ${s.sku} p${s.page ?? "?"} €${s.listEur} → ₺${s.fiyat_tl}${s.otv ? " [ÖTV]" : " [A]"}`,
    );
  }

  if (!DRY) {
    execSync("node scripts/rebuild-ekipmanlar-from-dept.mjs", { cwd: ROOT, stdio: "inherit" });
    console.log("[yuksel-reprice] ekipmanlar rebuild OK");
  }
}

main();
