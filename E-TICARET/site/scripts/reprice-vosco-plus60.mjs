#!/usr/bin/env node
/**
 * Vosco ürünlerine %60 zam (site satış fiyatı, KDV dahil).
 *   node scripts/reprice-vosco-plus60.mjs
 *   node scripts/reprice-vosco-plus60.mjs --dry-run
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPT_DIR = path.join(ROOT, "public/data/dept");
const MASTER = path.join(ROOT, "public/data/equsto-katalog-master.json");
const MULT = 1.6;
const DRY = process.argv.includes("--dry-run");

function fmtTry(n) {
  const parts = Number(n).toFixed(2).split(".");
  const int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${int},${parts[1]}`;
}

function isVosco(row) {
  if (!row || typeof row !== "object") return false;
  if (String(row.brand || row.marka || "").toLowerCase() === "vosco") return true;
  if (String(row.marka_kodu || "").toUpperCase() === "VOSCO") return true;
  const id = String(row.id || "");
  if (id.startsWith("vosco__") || id.startsWith("vosco-")) return true;
  if (String(row.equsto_kod || "").toUpperCase().includes("VOSCO")) return true;
  return false;
}

function bumpNum(v) {
  const n = Number(v);
  if (!(n > 0)) return null;
  return Math.round(n * MULT * 100) / 100;
}

function bumpInt(v) {
  const n = bumpNum(v);
  if (n == null) return null;
  return Math.round(n);
}

function patchSpecs(specs, newTl) {
  if (!specs || !(newTl > 0)) return specs;
  let s = String(specs);
  const money = `₺${fmtTry(newTl)}`;
  if (/Fiyat \(KDV dahil\)\s*:/i.test(s)) {
    s = s.replace(/Fiyat \(KDV dahil\)\s*:\s*₺[\d.\s]+(?:,\d+)?/i, `Fiyat (KDV dahil): ${money}`);
  }
  if (/Equsto satış \(TL,\s*KDV dahil\)\s*:/i.test(s)) {
    s = s.replace(
      /Equsto satış \(TL,\s*KDV dahil\)\s*:\s*₺?[\d.\s]+(?:,\d+)?(?:\s*TL)?/i,
      `Equsto satış (TL, KDV dahil): ${money}`,
    );
  }
  if (/KDV dahil:\s*₺/i.test(s)) {
    s = s.replace(/KDV dahil:\s*₺[\d.\s]+(?:,\d+)?/i, `KDV dahil: ${money}`);
  }
  return s;
}

function repriceRow(row) {
  const oldTl = Number(row.fiyat_tl) || 0;
  if (!(oldTl > 0) && !(Number(row.satis_fiyati_tl) > 0) && !(Number(row.site_fiyat_kdv_dahil) > 0)) {
    return null;
  }

  const next = { ...row };
  const newTl = bumpInt(row.fiyat_tl) ?? bumpInt(row.site_fiyat_kdv_dahil) ?? bumpInt(row.satis_fiyati_tl);
  if (!(newTl > 0)) return null;

  next.fiyat_tl = newTl;
  next.price = `₺${fmtTry(newTl)} KDV dahil`;

  const net = bumpInt(row.fiyat_tl_net);
  if (net != null) next.fiyat_tl_net = net;

  const satis = bumpNum(row.satis_fiyati_tl);
  if (satis != null) next.satis_fiyati_tl = satis;

  const siteKdv = bumpNum(row.site_fiyat_kdv_dahil);
  if (siteKdv != null) {
    next.site_fiyat_kdv_dahil = siteKdv;
    next.site_fiyat_str = fmtTry(siteKdv);
  }

  const eur = bumpNum(row.fiyat_eur);
  if (eur != null) next.fiyat_eur = eur;

  const satisEur = bumpNum(row.satis_fiyati_eur);
  if (satisEur != null) next.satis_fiyati_eur = satisEur;

  if (next.specs) next.specs = patchSpecs(next.specs, newTl);

  next.fiyat_zam_oran = 0.6;
  next.fiyat_zam_not = "vosco +%60 (2026-12-18)";

  return { next, oldTl, newTl };
}

function patchArrayFile(filePath) {
  if (!fs.existsSync(filePath)) return { updated: 0, samples: [] };
  const raw = fs.readFileSync(filePath, "utf8");
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) return { updated: 0, samples: [] };

  let updated = 0;
  const samples = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!isVosco(row)) continue;
    const r = repriceRow(row);
    if (!r) continue;
    rows[i] = r.next;
    updated++;
    if (samples.length < 5) {
      samples.push({
        id: row.id || row.sku || row.name,
        oldTl: r.oldTl,
        newTl: r.newTl,
      });
    }
  }

  if (!DRY && updated > 0) {
    fs.writeFileSync(filePath, JSON.stringify(rows));
  }
  return { updated, samples };
}

function patchMaster(filePath) {
  if (!fs.existsSync(filePath)) return { updated: 0, samples: [] };
  const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
  let rows;
  let wrap = null;
  if (Array.isArray(data)) {
    rows = data;
  } else if (data && typeof data === "object") {
    for (const k of ["products", "items", "data", "rows"]) {
      if (Array.isArray(data[k])) {
        rows = data[k];
        wrap = k;
        break;
      }
    }
    if (!rows) {
      // keyed map
      let updated = 0;
      const samples = [];
      for (const [key, row] of Object.entries(data)) {
        if (!isVosco(row)) continue;
        const r = repriceRow(row);
        if (!r) continue;
        data[key] = r.next;
        updated++;
        if (samples.length < 5) samples.push({ id: key, oldTl: r.oldTl, newTl: r.newTl });
      }
      if (!DRY && updated > 0) fs.writeFileSync(filePath, JSON.stringify(data));
      return { updated, samples };
    }
  } else {
    return { updated: 0, samples: [] };
  }

  let updated = 0;
  const samples = [];
  for (let i = 0; i < rows.length; i++) {
    if (!isVosco(rows[i])) continue;
    const r = repriceRow(rows[i]);
    if (!r) continue;
    rows[i] = r.next;
    updated++;
    if (samples.length < 5) samples.push({ id: rows[i].id, oldTl: r.oldTl, newTl: r.newTl });
  }
  if (!DRY && updated > 0) {
    const out = wrap ? { ...data, [wrap]: rows } : rows;
    fs.writeFileSync(filePath, JSON.stringify(out));
  }
  return { updated, samples };
}

console.log(`Vosco +%60${DRY ? " (dry-run)" : ""}`);

const deptFiles = fs
  .readdirSync(DEPT_DIR)
  .filter((f) => f.endsWith(".json"))
  .sort();

let total = 0;
for (const f of deptFiles) {
  const fp = path.join(DEPT_DIR, f);
  const res = patchArrayFile(fp);
  if (res.updated) {
    total += res.updated;
    console.log(`${f}: ${res.updated}`);
    for (const s of res.samples) {
      console.log(`  ${s.id}: ₺${fmtTry(s.oldTl)} → ₺${fmtTry(s.newTl)}`);
    }
  }
}

const master = patchMaster(MASTER);
if (master.updated) {
  total += master.updated;
  console.log(`equsto-katalog-master.json: ${master.updated}`);
}

console.log(`Toplam satır: ${total}`);

if (!DRY && total > 0) {
  const rebuild = path.join(ROOT, "scripts/rebuild-ekipmanlar-from-dept.mjs");
  if (fs.existsSync(rebuild)) {
    console.log("rebuild-ekipmanlar-from-dept…");
    const r = spawnSync("node", [rebuild], { cwd: ROOT, stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status || 1);
  }
}

console.log("OK");
