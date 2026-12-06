#!/usr/bin/env node
/**
 * Resmi Faema (media.faema.com) + CM galeri görsellerini ürünlere yazar.
 * Sıra: katalog/studio → detay → mekan/lifestyle
 *
 *   node scripts/apply-faema-official-galleries.mjs --apply
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import sharp from "sharp";
import { collectValidPhotos, normalizeRel } from "./lib/image-enrich/photos.mjs";
import {
  cafemarktImageIdFromRel,
  canonicalLocalRelFromGalleryEntry,
  extractCafemarktGallery,
  fetchCafemarktHtml,
  preferBUrl,
} from "./lib/image-enrich/cafemarkt-gallery.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPT = path.join(ROOT, "public/data/dept/kahve.json");
const PLP = path.join(ROOT, "scripts/data/cm-import/faema-plp.json");
const OFF_SRC = path.join(ROOT, "tmp/faemina-images/official");
const OFF_DEST = path.join(ROOT, "public/images/catalog/faema/faemina");
const REPORT = path.join(ROOT, "scripts/data/image-enrich/faema-official-apply.json");

const UA = "Mozilla/5.0 (Equsto; +https://equsto.com)";
const MIN_BYTES = 8000;
const MIN_PX = 500;
const TARGET_PX = 1000;
const MAX_GALLERY = 12;

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const apply = argv.includes("--apply") || !dryRun;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function nk(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function isFaemaRow(row) {
  const blob = `${row.id || ""} ${row.brand || ""} ${row.name || ""} ${row.sku || ""}`.toLowerCase();
  return blob.includes("faema") || blob.includes("faemina");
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

function orderCatalogFirst(classified) {
  const idNum = (rel) => Number(cafemarktImageIdFromRel(rel) || 0);
  const katalog = classified.filter((x) => x.kind === "katalog");
  const detay = classified.filter((x) => x.kind === "detay");
  const mekan = classified.filter((x) => x.kind === "mekan");
  katalog.sort((a, b) => {
    if (a.reason === "white" && b.reason !== "white") return -1;
    if (b.reason === "white" && a.reason !== "white") return 1;
    return idNum(b.rel) - idNum(a.rel);
  });
  return [...katalog, ...detay, ...mekan].map((x) => x.rel).slice(0, MAX_GALLERY);
}

async function installOfficialFaemina() {
  await fsp.mkdir(OFF_DEST, { recursive: true });
  /** @type {{rel:string, kind:string}[]} */
  const installed = [];
  const map = [
    // katalog/studio (siyah fon MAIN — renk varyantı; katalog grubuna)
    { file: "UU110Z1BF999A-07-MAIN-1000x1000-01.png", kind: "katalog", out: "faemina-main-studio.jpg" },
    // detay
    { file: "FAEMINA-09-CARATTERISTICA-1000x1000-01.jpg", kind: "detay", out: "faemina-detail-01.jpg" },
    { file: "FAEMINA-09-CARATTERISTICA-1000x1000-02.jpg", kind: "detay", out: "faemina-detail-02.jpg" },
    { file: "FAEMINA-02-DETTAGLIO-HR-01.jpg", kind: "detay", out: "faemina-dettaglio-01.jpg" },
    { file: "FAEMINA-02-DETTAGLIO-HR-02.jpg", kind: "detay", out: "faemina-dettaglio-02.jpg" },
    // mekan
    { file: "FAEMINA-01-HERO-1000x1000-01.jpg", kind: "mekan", out: "faemina-hero-outdoor.jpg" },
    { file: "FAEMINA-04-WOW-1000x1000-01.jpg", kind: "mekan", out: "faemina-wow-outdoor.jpg" },
    { file: "FAEMINA-06-GALLERIA-1000x1000-08.jpg", kind: "mekan", out: "faemina-gal-08.jpg" },
    { file: "FAEMINA-06-GALLERIA-1000x1000-03.jpg", kind: "mekan", out: "faemina-gal-03.jpg" },
    { file: "FAEMINA-06-GALLERIA-1000x1000-04.jpg", kind: "mekan", out: "faemina-gal-04.jpg" },
    { file: "FAEMINA-06-GALLERIA-1000x1000-05.jpg", kind: "mekan", out: "faemina-gal-05.jpg" },
    { file: "FAEMINA-06-GALLERIA-1000x1000-06.jpg", kind: "mekan", out: "faemina-gal-06.jpg" },
    { file: "FAEMINA-06-GALLERIA-1000x1000-02.jpg", kind: "mekan", out: "faemina-gal-02.jpg" },
    { file: "FAEMINA-06-GALLERIA-1000x1000-07.jpg", kind: "mekan", out: "faemina-gal-07.jpg" },
  ];

  for (const item of map) {
    const src = path.join(OFF_SRC, item.file);
    const destAbs = path.join(OFF_DEST, item.out);
    const rel = `images/catalog/faema/faemina/${item.out}`;
    if (!fs.existsSync(src)) {
      console.log("[skip missing]", item.file);
      continue;
    }
    if (!dryRun) {
      const buf = await fsp.readFile(src);
      await processJpeg(buf, destAbs);
    }
    installed.push({ rel, kind: item.kind });
    console.log("[official]", item.kind, item.out);
  }
  return installed;
}

function loadPlp() {
  const items = JSON.parse(fs.readFileSync(PLP, "utf8")).items || [];
  const byCode = new Map();
  for (const it of items) {
    const c = nk(it.code);
    if (c && it.url) byCode.set(c, it);
  }
  return { items, byCode };
}

function resolveCmUrl(row, plp) {
  const direct = String(row.cafemarkt_url || row.kaynak_url || "").trim();
  if (direct.includes("cafemarkt.com")) return direct;
  for (const c of [row.sku, row.marka_urun_kodu, row.equsto_kod, row.model].map(nk).filter(Boolean)) {
    if (plp.byCode.has(c)) return plp.byCode.get(c).url;
    const stripped = c.replace(/^(197|9580|9999)/, "");
    if (stripped && plp.byCode.has(stripped)) return plp.byCode.get(stripped).url;
  }
  const name = nk(row.name);
  let best = null;
  let bestScore = 0;
  for (const it of plp.items) {
    const iname = nk(it.name);
    const tokens = [
      "faemina",
      "emblema",
      "prestige",
      "enova",
      "granditalia",
      "barcode",
      "groundbreaker",
      "xcompact",
      "e71",
      "e61",
      "e98",
      "e91",
    ];
    const shared = tokens.find((t) => name.includes(t) && iname.includes(t));
    if (!shared) continue;
    let score = shared.length;
    for (const g of ["a1", "a2", "a3", "a4", "s1", "s2", "s3", "gti"]) {
      if (name.includes(g) && iname.includes(g)) score += 3;
    }
    if (score > bestScore) {
      bestScore = score;
      best = it;
    }
  }
  return best && bestScore >= 6 ? best.url : "";
}

function resolveLocalVariant(rel) {
  const n = normalizeRel(rel);
  if (!n) return "";
  const abs = path.join(ROOT, "public", n);
  if (fs.existsSync(abs) && fs.statSync(abs).size >= MIN_BYTES) return n;
  const m = n.match(/^(.*-)(\d+)-(\d+)-([bok])(\.(?:jpe?g|png|webp))$/i);
  if (!m) return "";
  const [, prefix, id, ver, , ext] = m;
  for (const size of ["b", "B", "o", "O"]) {
    const cand = `${prefix}${id}-${ver}-${size}${ext.toLowerCase()}`;
    const candAbs = path.join(ROOT, "public", cand);
    if (fs.existsSync(candAbs) && fs.statSync(candAbs).size >= MIN_BYTES) return cand;
  }
  return "";
}

async function fetchCmGalleryRels(url) {
  if (!url) return [];
  const html = await fetchCafemarktHtml(url);
  const gallery = extractCafemarktGallery(html, url);
  const rels = [];
  for (const entry of gallery.slice(0, MAX_GALLERY + 2)) {
    const preferred = canonicalLocalRelFromGalleryEntry(entry);
    const existing = resolveLocalVariant(preferred);
    if (existing) {
      rels.push(existing);
      continue;
    }
    if (dryRun) {
      rels.push(preferred);
      continue;
    }
    const abs = path.join(ROOT, "public", preferred);
    const prefer = preferBUrl(entry);
    let ok = await downloadUrl(prefer, abs);
    if (!ok && prefer !== entry.url) ok = await downloadUrl(entry.url, abs);
    if (ok) rels.push(preferred);
    await sleep(50);
  }
  return rels;
}

async function main() {
  const official = await installOfficialFaemina();
  const rows = JSON.parse(fs.readFileSync(DEPT, "utf8"));
  const plp = loadPlp();
  const results = [];
  let updated = 0;

  for (const row of rows) {
    if (!isFaemaRow(row)) continue;
    const existing = collectValidPhotos(row.images);
    const url = resolveCmUrl(row, plp);
    let cmRels = [];
    try {
      if (url) cmRels = await fetchCmGalleryRels(url);
    } catch (e) {
      console.warn("[cm fail]", row.id, e.message || e);
    }

    const isFaemina = /faemina/i.test(String(row.id || "") + String(row.sku || "") + String(row.name || ""));
    let merged = dedupe([...cmRels, ...existing]);

    /** @type {{rel:string, kind:string, reason?:string}[]} */
    let classified = [];
    for (const rel of merged) {
      const use = resolveLocalVariant(rel) || rel;
      const c = await classifyRel(use);
      classified.push({ rel: use, kind: c.kind, reason: c.reason });
    }

    if (isFaemina) {
      // Resmi set: CM katalog → resmi studio/detay/mekan → CM mekan
      const offClass = official.map((o) => ({ rel: o.rel, kind: o.kind, reason: o.kind }));
      const cmKat = classified.filter((x) => x.kind === "katalog");
      const cmMek = classified.filter((x) => x.kind !== "katalog");
      const offKat = offClass.filter((x) => x.kind === "katalog");
      const offDet = offClass.filter((x) => x.kind === "detay");
      const offMek = offClass.filter((x) => x.kind === "mekan");
      cmKat.sort(
        (a, b) =>
          Number(cafemarktImageIdFromRel(b.rel) || 0) - Number(cafemarktImageIdFromRel(a.rel) || 0),
      );
      cmMek.sort(
        (a, b) =>
          Number(cafemarktImageIdFromRel(a.rel) || 0) - Number(cafemarktImageIdFromRel(b.rel) || 0),
      );
      const ordered = [...cmKat, ...offKat, ...offDet, ...offMek, ...cmMek];
      merged = dedupe(ordered.map((x) => x.rel)).slice(0, MAX_GALLERY);
      const kindBy = new Map(ordered.map((x) => [x.rel, x]));
      classified = merged.map((rel) => kindBy.get(rel) || { rel, kind: "mekan" });
    } else {
      const tagged = await Promise.all(
        merged.map(async (rel) => {
          const use = resolveLocalVariant(rel) || rel;
          const c = await classifyRel(use);
          return { rel: use, kind: c.kind, reason: c.reason };
        }),
      );
      merged = orderCatalogFirst(tagged);
      const kindBy = new Map(tagged.map((x) => [x.rel, x]));
      classified = merged.map((rel) => kindBy.get(rel) || { rel, kind: "mekan" });
    }

    const before = existing;
    const changed =
      merged.length !== before.length || merged.some((p, i) => p !== before[i]);

    if (changed && apply && !dryRun) {
      row.images = merged;
      row.image = merged[0];
      if (url && !row.cafemarkt_url) row.cafemarkt_url = url;
      updated++;
    }

    if (changed || isFaemina) {
      results.push({
        id: row.id,
        sku: row.sku,
        name: row.name,
        url,
        before: before.length,
        after: merged.length,
        changed,
        images: merged,
        kinds: classified.map((c) => ({ file: path.basename(c.rel), kind: c.kind })),
      });
    }
  }

  if (apply && !dryRun && updated > 0) {
    fs.writeFileSync(DEPT, JSON.stringify(rows), "utf8");
    console.log("[faema-off] wrote kahve.json updated=", updated);
    const rebuild = spawnSync(process.execPath, ["scripts/rebuild-ekipmanlar-from-dept.mjs"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    if (rebuild.status !== 0) {
      console.error(rebuild.stderr || rebuild.stdout);
      throw new Error("rebuild failed");
    }
    console.log(rebuild.stdout.trim());
    spawnSync("npm", ["run", "legacy-pdp:build"], { cwd: ROOT, encoding: "utf8", shell: true });
  }

  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  fs.writeFileSync(
    REPORT,
    JSON.stringify({ generatedAt: new Date().toISOString(), dryRun, updated, results }, null, 2),
    "utf8",
  );
  console.log(
    JSON.stringify(
      {
        updated,
        faemina: results.find((r) => /faemina/i.test(r.id)),
        sample: results.filter((r) => r.changed).slice(0, 8).map((r) => ({
          id: r.id,
          before: r.before,
          after: r.after,
        })),
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
