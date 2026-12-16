/**
 * ATALAY 2026 İTHAL: ithal kaynaklı Animo, Santos, Faema, Sayl, Dito Sama.
 * Katalogda olmayanlar kalkar. Eşleşenlerin fiyatı liste × 0.50 × EUR × 1.20.
 * CafeMarkt kartları ve Unox kodları durur (Unox kodlama ayrı iş).
 *
 *   node scripts/apply-atalay-ithal-2026.mjs --dry-run
 *   node scripts/apply-atalay-ithal-2026.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchTcmbEurRate } from "./fetch-tcmb-kur.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPT_DIR = path.join(ROOT, "public/data/dept");
const CATALOG = path.join(ROOT, "scripts/data/atalay-ithal-2026.json");
const DRY = process.argv.includes("--dry-run");
const SATIS = 0.5;

const PRUNE_BRANDS = new Set(["animo", "dito sama", "faema", "santos", "sayl"]);

function compact(s) {
  return String(s || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function slug(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
}

function fmtTry(n) {
  return `₺${Number(n).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function priceOf(liste, eur) {
  const satis = Math.round(liste * SATIS * 100) / 100;
  const net = Math.round(satis * eur);
  const fiyat = Math.round(net * 1.2);
  const havale = Math.round(fiyat * 0.98);
  return { satis, net, fiyat, havale };
}

function isIthal(row) {
  const src = `${row.kaynak_fiyat_listesi || ""} ${row.kaynak || ""} ${row.fiyat_kaynak || ""}`.toLowerCase();
  if (src.includes("cafemarkt")) return false;
  return src.includes("atalay") && src.includes("ithal");
}

function codesOf(row) {
  const out = new Set();
  const add = (s) => {
    const c = compact(s);
    if (c.length >= 2 && c.length <= 32) out.add(c);
  };
  add(row.model);
  add(row.sku);
  add(row.marka_urun_kodu);
  const model = String(row.model || "");
  add(model.split(" - ")[0]);
  const no = String(row.sku || row.model || "").match(/NO\.?\s*(\d+)\s*([A-Z])?/i);
  if (no) add(`NO${no[1]}${no[2] || ""}`);
  for (const m of String(`${row.model || ""} ${row.sku || ""}`).matchAll(/\d{5,7}/g)) add(m[0]);
  return [...out];
}

function deptFileFor(item) {
  if (item.brand === "Sayl") return "sogutma.json";
  if (item.brand === "Faema" || item.brand === "Animo") return "kahve.json";
  if (item.brand === "Santos") return item.page >= 95 && item.page <= 96 ? "kahve.json" : "hazirlik.json";
  if (item.brand === "Casadio") {
    if (/mikser|blender|f4|ice|buz/i.test(item.model)) return "hazirlik.json";
    return "kahve.json";
  }
  return "hazirlik.json";
}

const catalog = JSON.parse(fs.readFileSync(CATALOG, "utf8"));
const tokenSet = new Set(catalog.tokens || []);
const byCode = new Map();
for (const p of catalog.products) {
  if (!byCode.has(p.code)) byCode.set(p.code, p);
}

const rates = await fetchTcmbEurRate();
if (rates.fallback) {
  console.error("TCMB kuru alınamadı, durdu");
  process.exit(1);
}
const eur = rates.rate;
console.log("[atalay-2026] EUR", eur, rates.tcmbDate);

const report = { updated: [], removed: [], added: [], kept: 0 };

const files = {};
for (const f of fs.readdirSync(DEPT_DIR).filter((x) => x.endsWith(".json") && !x.includes("_items"))) {
  files[f] = JSON.parse(fs.readFileSync(path.join(DEPT_DIR, f), "utf8"));
}

const usedCodes = new Set();

for (const [file, rows] of Object.entries(files)) {
  const next = [];
  for (const row of rows) {
    const brand = String(row.brand || "").toLowerCase();
    if (!PRUNE_BRANDS.has(brand) || !isIthal(row)) {
      const codes = codesOf(row);
      for (const c of codes) if (byCode.has(c)) usedCodes.add(c);
      next.push(row);
      continue;
    }
    const codes = codesOf(row);
    const hit = codes.find((c) => tokenSet.has(c) || byCode.has(c));
    if (!hit) {
      report.removed.push({ id: row.id, brand: row.brand, sku: row.sku, model: row.model, file, fiyat_tl: row.fiyat_tl });
      continue;
    }
    const priced = codes.map((c) => byCode.get(c)).find(Boolean);
    if (priced) {
      usedCodes.add(priced.code);
      const px = priceOf(priced.liste_eur, eur);
      const old = Number(row.fiyat_tl) || 0;
      if (Math.abs(px.fiyat - old) >= 1 && !row.fiyat_kilit) {
        report.updated.push({
          id: row.id,
          model: row.model,
          liste: priced.liste_eur,
          old_tl: old,
          new_tl: px.fiyat,
        });
        if (!DRY) {
          row.fiyat_tl = px.fiyat;
          row.price = `${fmtTry(px.fiyat)} KDV dahil`;
          row.fiyat_havale_tl = px.havale;
          row.liste_fiyati_eur = priced.liste_eur;
          row.satis_eur_indirimli = px.satis;
          row.satis_fiyati_eur = px.satis;
          row.satis_oran = SATIS;
          row.iskonto_oran = 50;
          row.fiyat_kaynak = "atalay-2026-ithal";
          row.kaynak_fiyat_listesi = "atalay-2026-ithal";
          row.kaynak = "atalay-2026-ithal-pdf";
          row.pdf_page = priced.page;
        }
      } else report.kept++;
    } else report.kept++;
    next.push(row);
  }
  files[file] = next;
}

for (const item of catalog.products) {
  if (usedCodes.has(item.code)) continue;
  if (/mevcuttur|so.utucu|^tall cup$|^model$/i.test(item.model)) continue;
  if (!/\d/.test(item.model) && !/^[A-Z]{2,8}$/.test(compact(item.model))) continue;
  const deptFile = deptFileFor(item);
  const px = priceOf(item.liste_eur, eur);
  const sku = item.model.replace(/\s+/g, ".").replace(/[^A-Za-z0-9.]/g, "").replace(/\.+/g, ".");
  const row = {
    id: `${slug(item.brand)}__${slug(item.model)}`,
    dept: deptFile.replace(/\.json$/, ""),
    brand: item.brand,
    name: `${item.brand} ${item.model}`,
    sku,
    model: item.model,
    marka_kodu: compact(item.brand),
    marka_urun_kodu: sku,
    equsto_kod: `EQ-${compact(item.brand)}.${sku}`,
    price: `${fmtTry(px.fiyat)} KDV dahil`,
    fiyat_tl: px.fiyat,
    fiyat_havale_tl: px.havale,
    liste_fiyati_eur: item.liste_eur,
    satis_eur_indirimli: px.satis,
    satis_fiyati_eur: px.satis,
    satis_oran: SATIS,
    iskonto_oran: 50,
    images: [],
    image: "",
    specs: `${item.brand} ${item.model}\nListe (EUR): ${item.liste_eur}\nSatış: liste × 0.50 + KDV %20\nKaynak: ATALAY 2026 İTHAL s.${item.page}`,
    fiyat_kaynak: "atalay-2026-ithal",
    kaynak_fiyat_listesi: "atalay-2026-ithal",
    kaynak: "atalay-2026-ithal-pdf",
    pdf_page: item.page,
  };
  report.added.push({ id: row.id, brand: item.brand, model: item.model, fiyat_tl: px.fiyat, dept: deptFile });
  if (!DRY) {
    // aynı id varsa ekleme
    const exists = Object.values(files).some((rows) => rows.some((r) => r.id === row.id));
    if (!exists) files[deptFile].push(row);
  }
  usedCodes.add(item.code);
}

if (!DRY) {
  for (const [file, rows] of Object.entries(files)) {
    const abs = path.join(DEPT_DIR, file);
    const prev = fs.readFileSync(abs, "utf8");
    const pretty = prev.includes("\n");
    const text = pretty ? JSON.stringify(rows, null, 2) + "\n" : JSON.stringify(rows);
    if (text !== prev) fs.writeFileSync(abs, text);
  }
}

const out = {
  eur,
  tcmbDate: rates.tcmbDate,
  updated: report.updated.length,
  removed: report.removed.length,
  added: report.added.length,
  kept: report.kept,
  removed_rows: report.removed,
  added_rows: report.added,
  updated_rows: report.updated.slice(0, 30),
};
fs.writeFileSync(path.join(ROOT, "scripts/data/atalay-ithal-2026-apply.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ updated: out.updated, removed: out.removed, added: out.added, kept: out.kept, dry: DRY }));
