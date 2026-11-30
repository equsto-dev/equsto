#!/usr/bin/env node
/**
 * Yüksel ithal 2025 fiyat yeniden hesaplama.
 *
 * Formül (onaylı):
 *   liste × 0.55 × 1.10 × kur × 1.20
 *   (satış %55 + %10 kar + KDV %20)
 *
 * Eşleme:
 *   - Öztiryakiler distribütör SKU → Yüksel ref haritası
 *   - TM* / ham Yüksel referans SKU
 *   - kaynak_fiyat_listesi: yuksel-2025-ithal*
 *
 *   node scripts/reprice-yuksel-ithal-2025.mjs
 *   node scripts/reprice-yuksel-ithal-2025.mjs --dry-run
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fetchTcmbEurRate } from "./fetch-tcmb-kur.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPT_DIR = path.join(ROOT, "public/data/dept");
const YUKSEL_SRC = [
  path.join(ROOT, "public/data/fiyat-listeleri/yuksel/2025-ithal/tum-urunler.json"),
  path.join(ROOT, "..", "..", "EQUSTO-WORK/public/data/fiyat-listeleri/yuksel/2025-ithal/tum-urunler.json"),
].find((p) => fs.existsSync(p));
const DRY = process.argv.includes("--dry-run");

const KDV = Number(process.env.EQUSTO_KDV_ORAN || "20");
const PAY_FACTOR = Number(process.env.EQUSTO_YUKSEL_ITHAL_PAY_FACTOR || "0.55");
const KAR = Number(process.env.EQUSTO_YUKSEL_ITHAL_KAR || "0.10");
const ISKONTO = 1 - PAY_FACTOR; // 0.45
const KAYNAK = "yuksel-2025-ithal-pdf";
const LISTE = "YÜKSEL İTHAL - 2025";

/** Öztiryakiler SKU → Yüksel PDF referans */
const SKU_TO_YUKSEL_REF = {
  "9860.MP160.VV": "34740",
  "9860.MP190.VV": "34750",
  "9860.MP190.C0": "34770",
  "9860.MP240.VV": "34760",
  "9860.MP250.C0": "34300B",
  "9810.MP350.U0": "34800L",
  "9810.MP350.CU": "34860L",
  "9810.MP450.UL": "34810L",
  "9860.MP450.C0": "34870L",
  "9860.MP550.A0": "34820LH",
  "9860.MP600.A0": "34830LH",
  "9810.MP800.UL": "34890L",
  "9840.CL50D.00": "24440",
  "9840.CL52D.00": "24490",
  "9840.CL55D.00": "2245",
  "9840.CL60D.00": "2325F",
  "9840.R201E.00": "2129D",
  "9840.R301C.00": "2525",
  "9860.000R2.00": "22100D",
  "9860.000R5.00": "24608M",
  "9860.00J80.00": "56000B",
};

const MANUAL_LISTE_EUR = {
  "34820LH": 1223.3,
  "34830LH": 1533.0,
};

const tcmb = await fetchTcmbEurRate();
const EUR_TRY =
  Number(process.env.EQUSTO_EUR_TRY) > 0 ? Number(process.env.EQUSTO_EUR_TRY) : tcmb.rate;
if (!(EUR_TRY > 0)) {
  console.error("[yuksel-ithal-reprice] TCMB kur alınamadı");
  process.exit(1);
}
if (tcmb.fallback && !process.argv.includes("--allow-fallback")) {
  console.error("[yuksel-ithal-reprice] TCMB fallback kur; --allow-fallback olmadan durdu");
  process.exit(2);
}

function fmtTry(n) {
  const parts = Number(n).toFixed(2).split(".");
  const int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${int},${parts[1]}`;
}

function normRef(s) {
  return String(s || "")
    .toUpperCase()
    .replace(/İ/g, "I")
    .replace(/Ğ/g, "G")
    .replace(/Ü/g, "U")
    .replace(/Ş/g, "S")
    .replace(/Ö/g, "O")
    .replace(/Ç/g, "C")
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9]/g, "");
}

function stripTm(sku) {
  return String(sku || "").replace(/^TM/i, "");
}

function isRobotCoupe(row) {
  return /robot\s*coupe/i.test(`${row?.brand || ""} ${row?.name || ""}`);
}

function isYukselIthalKaynak(row) {
  const k = String(row?.kaynak_fiyat_listesi || row?.kaynak || "").toLowerCase();
  return k.includes("yuksel-2025-ithal") || k.includes("yukselsatis");
}

function priceFromList(listEur) {
  const list = Number(listEur);
  let netEur = list * PAY_FACTOR * (1 + KAR);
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

function patchSpecs(specs, { listEur, netEur, yukselRef, fiyat_tl }) {
  let s = String(specs || "");
  const netLine = `Equsto net (satış %${Math.round(PAY_FACTOR * 100)} + %${Math.round(KAR * 100)} kar, EUR): ${netEur.toFixed(2)}`;

  if (/Kaynak:/i.test(s)) {
    s = s.replace(/Kaynak:[^\n]*/i, `Kaynak: ${LISTE}`);
  } else if (s) {
    s = `${s}\nKaynak: ${LISTE}`;
  }

  if (yukselRef) {
    if (/Yüksel referans:/i.test(s)) {
      s = s.replace(/Yüksel referans:[^\n]*/i, `Yüksel referans: ${yukselRef}`);
    } else {
      s += `\nYüksel referans: ${yukselRef}`;
    }
  }

  if (/Liste fiyatı \(EUR\):/i.test(s)) {
    s = s.replace(/Liste fiyatı \(EUR\):[^\n]*/i, `Liste fiyatı (EUR): ${listEur}`);
  } else if (s) {
    s += `\nListe fiyatı (EUR): ${listEur}`;
  }

  if (/Equsto (?:net|satış) \(/i.test(s)) {
    s = s.replace(/Equsto (?:net|satış) \([^)]*\):[^\n]*/i, netLine);
  } else if (s) {
    s += `\n${netLine}`;
  }

  if (/Formül:/i.test(s)) {
    s = s.replace(
      /Formül:[^\n]*/i,
      `Formül: liste × ${PAY_FACTOR} × ${1 + KAR} (satış %${Math.round(PAY_FACTOR * 100)} + %${Math.round(KAR * 100)} kar)`,
    );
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

  s = s
    .split("\n")
    .filter((line) => !/cafemarkt/i.test(line) && !/ozti-fiyat/i.test(line))
    .join("\n");

  return s.replace(/\n{3,}/g, "\n\n").trim();
}

function loadPdfIndex() {
  if (!YUKSEL_SRC) {
    console.error("[yuksel-ithal-reprice] PDF extract yok");
    process.exit(1);
  }
  const rows = JSON.parse(fs.readFileSync(YUKSEL_SRC, "utf8"));
  /** @type {Map<string, { listEur: number, page: number|null, raw: object }>} */
  const byRef = new Map();
  for (const item of rows) {
    const listEur = Number(item.fiyat_euro);
    if (!(listEur > 0)) continue;
    const keys = [item.sku, item.model].map((x) => normRef(x)).filter(Boolean);
    const page = item.page != null ? Number(item.page) : null;
    for (const k of keys) {
      if (!byRef.has(k)) byRef.set(k, { listEur, page, raw: item });
    }
  }
  for (const [ref, eur] of Object.entries(MANUAL_LISTE_EUR)) {
    const k = normRef(ref);
    if (!byRef.has(k)) byRef.set(k, { listEur: eur, page: null, raw: { sku: ref } });
  }
  return { rows: rows.length, byRef, src: YUKSEL_SRC };
}

function resolveYukselRef(row, pdf) {
  const sku = String(row.sku || "").trim();
  if (SKU_TO_YUKSEL_REF[sku]) return SKU_TO_YUKSEL_REF[sku];

  const candidates = [
    row.yuksel_ref,
    sku,
    stripTm(sku),
    row.model,
    stripTm(row.model),
    String(row.id || "").replace(/^.*__/, ""),
  ]
    .map((x) => normRef(x))
    .filter(Boolean);

  for (const k of candidates) {
    if (pdf.byRef.has(k)) return k;
  }
  return null;
}

function shouldConsider(row) {
  if (SKU_TO_YUKSEL_REF[String(row.sku || "").trim()]) return true;
  if (isYukselIthalKaynak(row)) return true;
  if (isRobotCoupe(row)) return true;
  const brand = String(row.brand || "");
  if (/yüksel|yuksel/i.test(brand) && /^TM/i.test(String(row.sku || ""))) return true;
  return false;
}

function applyRow(row, pdf) {
  if (!shouldConsider(row)) return { changed: false, reason: "skip" };

  const ref = resolveYukselRef(row, pdf);
  if (!ref) return { changed: false, reason: "no-pdf" };

  const hit = pdf.byRef.get(normRef(ref));
  if (!hit) return { changed: false, reason: "no-pdf" };

  // Yanlış pozitifleri ele: PDF ref eşleşti ama ürün Robot Coupe / Yüksel ithal değilse atla
  // (ör. rastgele aynı sayısal SKU). Harita ve mevcut ithal/yüksel kaynakları her zaman OK.
  const mapped = Boolean(SKU_TO_YUKSEL_REF[String(row.sku || "").trim()]);
  if (!mapped && !isYukselIthalKaynak(row) && !isRobotCoupe(row) && !/yüksel|yuksel/i.test(String(row.brand || ""))) {
    return { changed: false, reason: "skip" };
  }

  const px = priceFromList(hit.listEur);
  const before = {
    liste: row.liste_fiyati_eur,
    fiyat_tl: row.fiyat_tl,
    net: row.satis_eur_net ?? row.satis_eur_indirimli,
  };

  row.liste_fiyati_eur = hit.listEur;
  row.satis_eur_net = px.netEur;
  row.satis_eur_indirimli = px.netEur;
  row.fiyat_tl_net = px.fiyat_tl_net;
  row.fiyat_tl = px.fiyat_tl;
  row.price = px.price;
  row.iskonto_oran = Math.round(ISKONTO * 100); // 45
  row.kar_oran = Math.round(KAR * 100);
  row.kaynak_fiyat_listesi = KAYNAK;
  row.fiyat_kaynak = KAYNAK;
  row.yuksel_ref = ref;
  if (hit.page != null) {
    row.page = hit.page;
    row.pdf_page = hit.page;
  }

  delete row.cafemarkt_fiyat_kdv_dahil;
  delete row.cafemarkt_fiyat_equsto_kdv_dahil;
  delete row.cafemarkt_indirim_oran;
  delete row.cafemarkt_url;

  row.specs = patchSpecs(row.specs, {
    listEur: hit.listEur,
    netEur: px.netEur,
    yukselRef: ref,
    fiyat_tl: px.fiyat_tl,
  });

  const changed =
    Number(before.liste) !== hit.listEur ||
    Number(before.fiyat_tl) !== px.fiyat_tl ||
    Number(before.net) !== px.netEur;

  return { changed, listEur: hit.listEur, fiyat_tl: px.fiyat_tl, ref, page: hit.page };
}

function main() {
  const pdf = loadPdfIndex();
  console.log(
    `[yuksel-ithal-reprice] PDF ${pdf.rows} kalem (${pdf.src}), kur ${EUR_TRY}, satış %${Math.round(PAY_FACTOR * 100)} + kar %${Math.round(KAR * 100)}`,
  );

  const deptFiles = fs.readdirSync(DEPT_DIR).filter((f) => f.endsWith(".json"));
  let touched = 0;
  let changed = 0;
  let missing = 0;
  const samples = [];

  for (const file of deptFiles) {
    const fp = path.join(DEPT_DIR, file);
    const rows = JSON.parse(fs.readFileSync(fp, "utf8"));
    if (!Array.isArray(rows)) continue;
    let fileChanged = false;
    for (const row of rows) {
      const res = applyRow(row, pdf);
      if (res.reason === "skip") continue;
      touched++;
      if (res.reason === "no-pdf") {
        missing++;
        continue;
      }
      if (res.changed) {
        changed++;
        fileChanged = true;
        if (samples.length < 16 || /MP160|CL50|J80/i.test(String(row.sku))) {
          samples.push({
            dept: file,
            sku: row.sku,
            ref: res.ref,
            page: res.page,
            listEur: res.listEur,
            fiyat_tl: res.fiyat_tl,
          });
        }
      }
    }
    if (fileChanged && !DRY) {
      fs.writeFileSync(fp, JSON.stringify(rows), "utf8");
      console.log(`[yuksel-ithal-reprice] yazıldı ${file}`);
    }
  }

  console.log(
    `[yuksel-ithal-reprice] aday=${touched} değişen=${changed} pdf-yok=${missing}${DRY ? " (dry-run)" : ""}`,
  );
  for (const s of samples.sort((a, b) => String(a.sku).localeCompare(String(b.sku)))) {
    console.log(`  ${s.sku} → ref ${s.ref} €${s.listEur} → ₺${s.fiyat_tl}`);
  }

  if (!DRY) {
    execSync("node scripts/rebuild-ekipmanlar-from-dept.mjs", { cwd: ROOT, stdio: "inherit" });
    console.log("[yuksel-ithal-reprice] ekipmanlar rebuild OK");
  }
}

main();
