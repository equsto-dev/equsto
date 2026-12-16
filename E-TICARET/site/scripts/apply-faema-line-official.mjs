#!/usr/bin/env node
/**
 * Resmi Faema line galerilerini (manifest JSON) indirip eşleşen ürünlere yazar.
 * Sıra: mevcut CM katalog → resmi MAIN/studio → detay → hero/wow/galeri → mevcut mekan
 *
 *   node scripts/apply-faema-line-official.mjs --apply
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import sharp from "sharp";
import { collectValidPhotos, normalizeRel } from "./lib/image-enrich/photos.mjs";
import { cafemarktImageIdFromRel } from "./lib/image-enrich/cafemarkt-gallery.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPT = path.join(ROOT, "public/data/dept/kahve.json");
const MANIFEST_DIR = path.join(ROOT, "scripts/data/image-enrich/faema-official-manifests");
const DEST_ROOT = path.join(ROOT, "public/images/catalog/faema");
const REPORT = path.join(ROOT, "scripts/data/image-enrich/faema-line-official-apply.json");

const UA = "Mozilla/5.0 (Equsto; +https://equsto.com)";
const MIN_BYTES = 8000;
const MIN_PX = 500;
const TARGET_PX = 1000;
const MAX_GALLERY = 14;

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const apply = argv.includes("--apply") || !dryRun;

/** line key → match tokens in product name/sku/id */
const LINE_MATCH = {
  e71e: { tokens: ["e71e", "e71 e", "e71"], exclude: ["touch", "faemina"], folder: "e71e" },
  e71touch: { tokens: ["e71touch", "e71 touch", "tou"], require: ["e71"], folder: "e71touch" },
  emblema: { tokens: ["emblema"], folder: "emblema" },
  president: { tokens: ["president"], folder: "president" },
  enova: { tokens: ["enova"], folder: "enova" },
  e98: { tokens: ["e98"], folder: "e98" },
  e61: { tokens: ["e61"], folder: "e61" },
  prestige: { tokens: ["prestige"], folder: "prestige" },
  xcompact: { tokens: ["x compact", "xcompact"], folder: "xcompact" },
  granditalia: { tokens: ["granditalia"], folder: "granditalia" },
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function nk(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function blobOf(row) {
  return nk(`${row.id || ""} ${row.sku || ""} ${row.name || ""} ${row.brand || ""}`);
}

function isFaemaRow(row) {
  const b = `${row.id || ""} ${row.brand || ""} ${row.name || ""}`.toLowerCase();
  return b.includes("faema") || b.includes("faemina");
}

function classifyOfficialFile(file) {
  const f = file.toUpperCase();
  if (f.includes("MAIN")) return "katalog";
  if (f.includes("DETTAGLIO") || f.includes("CARATTERISTICA") || f.includes("DETAIL")) return "detay";
  if (f.includes("HERO") || f.includes("WOW") || f.includes("GALLERIA") || f.includes("GAL-")) return "mekan";
  return "mekan";
}

function outName(file) {
  return file
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/\.png$/i, ".jpg")
    .replace(/\.jpe?g$/i, ".jpg");
}

async function processJpeg(buf, destAbs) {
  if (!buf || buf.length < MIN_BYTES) return null;
  let pipeline = sharp(buf, { failOn: "none" }).rotate();
  const meta = await pipeline.metadata();
  const w = meta.width || 0;
  const h = meta.height || 0;
  if (w < 64 || h < 64) return null;
  if (w < MIN_PX || h < MIN_PX || Math.max(w, h) < TARGET_PX) {
    const scale = Math.max(MIN_PX / w, MIN_PX / h, TARGET_PX / Math.max(w, h));
    pipeline = sharp(buf, { failOn: "none" })
      .rotate()
      .resize({
        width: Math.max(MIN_PX, Math.round(w * scale)),
        height: Math.max(MIN_PX, Math.round(h * scale)),
        fit: "fill",
      });
  } else {
    pipeline = sharp(buf, { failOn: "none" }).rotate();
  }
  const out = await pipeline.jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  await fsp.mkdir(path.dirname(destAbs), { recursive: true });
  await fsp.writeFile(destAbs, out);
  return out.length;
}

async function downloadUrl(url, destAbs) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Referer: "https://www.faema.com/" },
  });
  if (!res.ok) return null;
  return processJpeg(Buffer.from(await res.arrayBuffer()), destAbs);
}

async function classifyRel(rel) {
  const abs = path.join(ROOT, "public", rel);
  if (!fs.existsSync(abs)) return { kind: "mekan", reason: "missing" };
  try {
    const { data, info } = await sharp(abs, { failOn: "none" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const w = info.width;
    const h = info.height;
    const ch = info.channels;
    const lum = (x, y) => {
      const i = (y * w + x) * ch;
      return (data[i] + data[i + 1] + data[i + 2]) / 3;
    };
    const inset = Math.max(2, Math.floor(Math.min(w, h) * 0.02));
    const stepX = Math.max(1, Math.floor(w / 36));
    const stepY = Math.max(1, Math.floor(h / 36));
    const vals = [];
    for (let x = inset; x < w - inset; x += stepX) vals.push(lum(x, inset), lum(x, h - 1 - inset));
    for (let y = inset; y < h - inset; y += stepY) vals.push(lum(inset, y), lum(w - 1 - inset, y));
    const whiteRatio = vals.filter((v) => v >= 235).length / vals.length;
    const blackRatio = vals.filter((v) => v <= 35).length / vals.length;
    if (whiteRatio >= 0.82) return { kind: "katalog", reason: "white" };
    if (blackRatio >= 0.82) return { kind: "katalog", reason: "black" };
    return { kind: "mekan", reason: "mid" };
  } catch {
    return { kind: "mekan", reason: "err" };
  }
}

function dedupe(rels) {
  const out = [];
  const seenP = new Set();
  const seenId = new Set();
  for (const p of rels) {
    const n = normalizeRel(p);
    if (!n) continue;
    const key = n.toLowerCase();
    if (seenP.has(key)) continue;
    const id = cafemarktImageIdFromRel(n);
    if (id && seenId.has(id)) continue;
    seenP.add(key);
    if (id) seenId.add(id);
    out.push(n);
  }
  return out;
}

function matchLine(row, lineKey) {
  const cfg = LINE_MATCH[lineKey];
  if (!cfg) return false;
  const b = blobOf(row);
  if (cfg.exclude && cfg.exclude.some((t) => b.includes(nk(t)))) return false;
  if (cfg.require && !cfg.require.every((t) => b.includes(nk(t)))) return false;
  // touch: special — name has touch OR sku has TOU
  if (lineKey === "e71touch") {
    return b.includes("e71") && (b.includes("touch") || b.includes("tou") || /e71.*tou/i.test(String(row.sku || "")));
  }
  if (lineKey === "e71e") {
    // e71 but not touch/faemina
    if (!b.includes("e71")) return false;
    if (b.includes("touch") || b.includes("tou") || /e71.*tou/i.test(String(row.sku || ""))) return false;
    return true;
  }
  return cfg.tokens.some((t) => b.includes(nk(t)));
}

async function installManifest(lineKey, manifest) {
  const cfg = LINE_MATCH[lineKey] || { folder: lineKey };
  const folder = cfg.folder || lineKey;
  const destDir = path.join(DEST_ROOT, folder);
  await fsp.mkdir(destDir, { recursive: true });
  /** @type {{rel:string, kind:string, file:string}[]} */
  const installed = [];
  for (const item of manifest.items || []) {
    /* Faema “MAIN” bazen ürün değil marka logosu (E71E UH235C5K5999A). */
    if (/uh235c5k5999a-07-main/i.test(item.file || "")) {
      console.log("[skip logo]", lineKey, item.file);
      continue;
    }
    const kind = classifyOfficialFile(item.file);
    const name = outName(item.file);
    const destAbs = path.join(destDir, name);
    const rel = `images/catalog/faema/${folder}/${name}`;
    if (!dryRun) {
      if (fs.existsSync(destAbs) && fs.statSync(destAbs).size >= MIN_BYTES) {
        installed.push({ rel, kind, file: item.file });
        continue;
      }
      const ok = await downloadUrl(item.url, destAbs);
      if (!ok) {
        console.warn("[dl fail]", item.file);
        continue;
      }
      await sleep(80);
    }
    installed.push({ rel, kind, file: item.file });
    console.log("[official]", lineKey, kind, name);
  }
  return installed;
}

function orderMerged(cmClassified, official) {
  const cmKat = cmClassified.filter((x) => x.kind === "katalog");
  const cmMek = cmClassified.filter((x) => x.kind !== "katalog");
  const offKat = official.filter((x) => x.kind === "katalog");
  const offDet = official.filter((x) => x.kind === "detay");
  const offMek = official.filter((x) => x.kind === "mekan");
  const idNum = (rel) => Number(cafemarktImageIdFromRel(rel) || 0);
  cmKat.sort((a, b) => {
    if (a.reason === "white" && b.reason !== "white") return -1;
    if (b.reason === "white" && a.reason !== "white") return 1;
    return idNum(b.rel) - idNum(a.rel);
  });
  return dedupe([
    ...cmKat.map((x) => x.rel),
    ...offKat.map((x) => x.rel),
    ...offDet.map((x) => x.rel),
    ...offMek.map((x) => x.rel),
    ...cmMek.map((x) => x.rel),
  ]).slice(0, MAX_GALLERY);
}

function rebuildCatalog() {
  const r = spawnSync("node", ["scripts/rebuild-ekipmanlar-from-dept.mjs"], {
    cwd: ROOT,
    encoding: "utf8",
    shell: true,
  });
  if (r.status !== 0) {
    console.warn("[rebuild]", r.stderr || r.stdout);
  } else {
    console.log("[rebuild] ekipmanlar ok");
  }
}

async function main() {
  const files = fs
    .readdirSync(MANIFEST_DIR)
    .filter((f) => f.endsWith(".json") && f !== "index.json");
  if (!files.length) {
    console.error("No manifests in", MANIFEST_DIR);
    process.exit(1);
  }

  /** @type {Map<string, {rel:string, kind:string, file:string}[]>} */
  const byLine = new Map();
  for (const f of files) {
    const lineKey = f.replace(/\.json$/i, "").toLowerCase();
    if (lineKey === "faemina") continue; // already handled separately
    const man = JSON.parse(fs.readFileSync(path.join(MANIFEST_DIR, f), "utf8"));
    const installed = await installManifest(lineKey, man);
    byLine.set(lineKey, installed);
    console.log(`[line] ${lineKey}: ${installed.length} images`);
  }

  const rows = JSON.parse(fs.readFileSync(DEPT, "utf8"));
  const results = [];
  let updated = 0;

  for (const row of rows) {
    if (!isFaemaRow(row)) continue;
    let matchedLine = "";
    let official = [];
    for (const [lineKey, imgs] of byLine) {
      if (matchLine(row, lineKey)) {
        matchedLine = lineKey;
        official = imgs;
        break;
      }
    }
    if (!matchedLine || !official.length) continue;

    const existing = collectValidPhotos(row.images);
    /** @type {{rel:string, kind:string, reason?:string}[]} */
    const cmClassified = [];
    for (const rel of existing) {
      if (String(rel).includes("/catalog/faema/")) continue;
      const c = await classifyRel(rel);
      cmClassified.push({ rel, kind: c.kind, reason: c.reason });
    }
    const next = orderMerged(cmClassified, official);
    const before = existing;
    const changed = JSON.stringify(before) !== JSON.stringify(next);
    if (changed && apply && !dryRun) {
      row.images = next;
      if (next[0]) row.image = next[0];
      updated += 1;
    }
    results.push({
      id: row.id,
      sku: row.sku,
      line: matchedLine,
      before: before.length,
      after: next.length,
      changed,
      images: next,
    });
    console.log(
      changed ? "[upd]" : "[ok]",
      matchedLine,
      row.sku || row.id,
      `${before.length}→${next.length}`
    );
  }

  if (apply && !dryRun) {
    await fsp.writeFile(DEPT, JSON.stringify(rows, null, 2) + "\n");
    rebuildCatalog();
  }

  const report = {
    generatedAt: new Date().toISOString(),
    dryRun: !apply || dryRun,
    updated,
    results,
  };
  await fsp.mkdir(path.dirname(REPORT), { recursive: true });
  await fsp.writeFile(REPORT, JSON.stringify(report, null, 2));
  console.log("[report]", REPORT, "updated=", updated);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
