#!/usr/bin/env node
/**
 * Faema ürün galerileri: CafeMarkt PDP’den zenginleştir + katalog/studio önce, mekan sonra.
 *
 *   node scripts/reorder-enrich-faema-galleries.mjs --dry-run
 *   node scripts/reorder-enrich-faema-galleries.mjs --apply
 *   node scripts/reorder-enrich-faema-galleries.mjs --apply --limit=5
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
const REPORT = path.join(ROOT, "scripts/data/image-enrich/faema-gallery-reorder.json");

const UA = "Mozilla/5.0 (Equsto; +https://equsto.com)";
const MIN_BYTES = 8000;
const MIN_PX = 500;
const TARGET_PX = 1000;
const MAX_GALLERY = 10;

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const apply = argv.includes("--apply") || !dryRun;
const limitArg = argv.find((a) => a.startsWith("--limit="));
const limit = limitArg ? Math.max(1, Number(limitArg.split("=")[1]) || 0) : 0;
const delayMs = 200;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function nk(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function isFaemaRow(row) {
  const blob = `${row.id || ""} ${row.brand || ""} ${row.oem_brand || ""} ${row.name || ""} ${row.sku || ""}`.toLowerCase();
  return blob.includes("faema") || blob.includes("faemina");
}

function loadPlpIndex() {
  const items = JSON.parse(fs.readFileSync(PLP, "utf8")).items || [];
  /** @type {Map<string, any>} */
  const byCode = new Map();
  /** @type {Map<string, any>} */
  const bySlug = new Map();
  for (const it of items) {
    const url = String(it.url || "").trim();
    if (!url) continue;
    const code = nk(it.code);
    if (code) byCode.set(code, it);
    try {
      const slug = new URL(url).pathname.replace(/\/+$/, "").split("/").pop();
      if (slug) bySlug.set(slug.toLowerCase(), it);
    } catch {
      /* ignore */
    }
  }
  return { items, byCode, bySlug };
}

function resolveCmUrl(row, plp) {
  const direct = String(row.cafemarkt_url || row.kaynak_url || "").trim();
  if (direct.includes("cafemarkt.com")) return direct;

  const candidates = [row.sku, row.marka_urun_kodu, row.equsto_kod, row.model, row.marka_kodu]
    .map(nk)
    .filter(Boolean);
  for (const c of candidates) {
    if (plp.byCode.has(c)) return plp.byCode.get(c).url;
    // strip dealer prefixes 197. / 9580.
    const stripped = c.replace(/^(197|9580|9999)/, "");
    if (stripped && plp.byCode.has(stripped)) return plp.byCode.get(stripped).url;
  }

  // fuzzy name: faemina / emblema-a3 / e71 …
  const name = nk(row.name);
  let best = null;
  let bestScore = 0;
  for (const it of plp.items) {
    const iname = nk(it.name);
    if (!iname || !name) continue;
    // require shared model token
    const tokens = ["faemina", "emblema", "prestige", "enova", "granditalia", "barcode", "groundbreaker", "xcompact", "e71", "e61", "e98", "e91"];
    const shared = tokens.find((t) => name.includes(t) && iname.includes(t));
    if (!shared) continue;
    let score = shared.length;
    // group count hint
    for (const g of ["a1", "a2", "a3", "a4", "s1", "s2", "s3", "gti"]) {
      if (name.includes(g) && iname.includes(g)) score += 3;
    }
    for (const color of ["siyah", "beyaz", "bakir", "gumus", "gold", "pearl", "wood", "copper"]) {
      if (name.includes(color) && iname.includes(color)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = it;
    }
  }
  if (best && bestScore >= 6) return best.url;
  return "";
}

/** Aynı CM id için yerelde B/O/K / büyük-küçük uzantı ara */
function resolveLocalRel(rel) {
  const n = normalizeRel(rel);
  if (!n) return "";
  const abs = path.join(ROOT, "public", n);
  if (fs.existsSync(abs) && fs.statSync(abs).size >= MIN_BYTES) return n;

  const m = n.match(/^(.*-)(\d+)-(\d+)-([bok])(\.(?:jpe?g|png|webp))$/i);
  if (!m) return "";
  const [, prefix, id, ver, , ext] = m;
  for (const size of ["b", "B", "o", "O", "k", "K"]) {
    for (const e of [ext, ext.toLowerCase(), ext.toUpperCase()]) {
      const cand = `${prefix}${id}-${ver}-${size}${e}`;
      const candAbs = path.join(ROOT, "public", cand);
      if (fs.existsSync(candAbs) && fs.statSync(candAbs).size >= MIN_BYTES) return cand;
    }
  }
  return "";
}

async function downloadProcessed(url, destAbs) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < MIN_BYTES) return null;
  let pipeline = sharp(buf, { failOn: "none" }).rotate();
  const meta = await pipeline.metadata();
  const w = meta.width || 0;
  const h = meta.height || 0;
  if (w < 64 || h < 64) return null;
  if (w < MIN_PX || h < MIN_PX || w < TARGET_PX || h < TARGET_PX) {
    const scale = Math.max(MIN_PX / w, MIN_PX / h, TARGET_PX / Math.max(w, h));
    const tw = Math.max(MIN_PX, Math.round(w * scale));
    const th = Math.max(MIN_PX, Math.round(h * scale));
    pipeline = sharp(buf, { failOn: "none" })
      .rotate()
      .resize({ width: tw, height: th, fit: "fill", withoutEnlargement: false });
  } else {
    pipeline = sharp(buf, { failOn: "none" }).rotate();
  }
  const out = await pipeline.jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  if (out.length < MIN_BYTES) return null;
  await fsp.mkdir(path.dirname(destAbs), { recursive: true });
  await fsp.writeFile(destAbs, out);
  return out.length;
}

/**
 * Kenar şeridi luminance → katalog (beyaz/siyah studio) vs mekan.
 * Letterbox’lı mekanlarda köşeler beyaz kalır; tüm çevre örneklenir.
 */
async function classifyRel(rel) {
  const resolved = resolveLocalRel(rel) || rel;
  const abs = path.join(ROOT, "public", resolved);
  if (!fs.existsSync(abs)) return { kind: "mekan", score: 0, reason: "missing", rel: resolved };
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
    for (let x = inset; x < w - inset; x += stepX) {
      vals.push(lum(x, inset), lum(x, h - 1 - inset));
    }
    for (let y = inset; y < h - inset; y += stepY) {
      vals.push(lum(inset, y), lum(w - 1 - inset, y));
    }
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const whiteRatio = vals.filter((v) => v >= 235).length / vals.length;
    const blackRatio = vals.filter((v) => v <= 35).length / vals.length;
    if (whiteRatio >= 0.82) return { kind: "katalog", score: mean, reason: "white" };
    if (blackRatio >= 0.82) return { kind: "katalog", score: mean, reason: "black" };
    return { kind: "mekan", score: mean, reason: "mid" };
  } catch (e) {
    return { kind: "mekan", score: 0, reason: String(e.message || e) };
  }
}

function dedupeRels(rels) {
  const out = [];
  const seenPath = new Set();
  const seenId = new Set();
  for (const p of rels) {
    const n = normalizeRel(p);
    if (!n) continue;
    const key = n.toLowerCase();
    if (seenPath.has(key)) continue;
    const id = cafemarktImageIdFromRel(n);
    if (id && seenId.has(id)) continue;
    seenPath.add(key);
    if (id) seenId.add(id);
    out.push(n);
  }
  return out;
}

async function ensureGalleryFiles(gallery) {
  const rels = [];
  for (const entry of gallery.slice(0, MAX_GALLERY + 2)) {
    const preferred = canonicalLocalRelFromGalleryEntry(entry);
    const existing = resolveLocalRel(preferred);
    if (existing) {
      rels.push(existing);
      continue;
    }
    if (dryRun) {
      // dry-run: sınıflandırma için yoksa atla; sadece path planı
      rels.push(preferred);
      continue;
    }
    const abs = path.join(ROOT, "public", preferred);
    const prefer = preferBUrl(entry);
    let bytes = await downloadProcessed(prefer, abs);
    if (!bytes && prefer !== entry.url) bytes = await downloadProcessed(entry.url, abs);
    if (bytes) rels.push(preferred);
    await sleep(60);
  }
  return rels;
}

function orderCatalogFirst(classified) {
  const katalog = classified.filter((x) => x.kind === "katalog");
  const mekan = classified.filter((x) => x.kind !== "katalog");
  // Beyaz katalog önce; CM id büyükten küçüğe (genelde hero/3-4 sonda numaralanır)
  const idNum = (rel) => Number(cafemarktImageIdFromRel(rel) || 0);
  katalog.sort((a, b) => {
    if (a.reason !== b.reason) {
      if (a.reason === "white") return -1;
      if (b.reason === "white") return 1;
    }
    return idNum(b.rel) - idNum(a.rel);
  });
  mekan.sort((a, b) => idNum(a.rel) - idNum(b.rel));
  return [...katalog, ...mekan].map((x) => x.rel).slice(0, MAX_GALLERY);
}

async function processRow(row, plp, stats) {
  const url = resolveCmUrl(row, plp);
  const existing = collectValidPhotos(row.images);

  let galleryRels = [];
  let galleryFound = 0;
  if (url) {
    try {
      const html = await fetchCafemarktHtml(url);
      const gallery = extractCafemarktGallery(html, url);
      galleryFound = gallery.length;
      if (gallery.length >= 2) {
        galleryRels = await ensureGalleryFiles(gallery);
        stats.fetched++;
      } else {
        stats.noGallery++;
      }
    } catch (e) {
      stats.errors.push({ id: row.id, url, err: String(e.message || e) });
    }
  } else {
    stats.noUrl++;
  }

  // Galeri yeterince zenginse hash/orphan ekleri at; değilse mevcutları koru
  const merged = dedupeRels(
    galleryRels.length >= 3 ? [...galleryRels] : [...galleryRels, ...existing],
  );
  if (!merged.length) return null;

  const classified = [];
  for (const rel of merged) {
    const c = await classifyRel(rel);
    const useRel = resolveLocalRel(rel) || rel;
    classified.push({ rel: useRel, kind: c.kind, score: c.score, reason: c.reason });
  }
  const ordered = orderCatalogFirst(classified);
  const before = existing;
  const changed =
    ordered.length !== before.length || ordered.some((p, i) => p !== before[i]);

  if (!changed) {
    stats.unchanged++;
    return { id: row.id, sku: row.sku, url, galleryFound, changed: false, images: ordered };
  }

  if (apply && !dryRun) {
    row.images = ordered;
    if (ordered[0]) row.image = ordered[0];
    if (url && !row.cafemarkt_url) row.cafemarkt_url = url;
    stats.updated++;
  } else {
    stats.wouldUpdate++;
  }

  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    url,
    galleryFound,
    before: before.length,
    after: ordered.length,
    changed: true,
    classified: classified.map((c) => ({
      rel: c.rel.split("/").pop(),
      kind: c.kind,
      reason: c.reason,
      score: Math.round(c.score),
    })),
    images: ordered,
  };
}

async function main() {
  const rows = JSON.parse(fs.readFileSync(DEPT, "utf8"));
  const plp = loadPlpIndex();
  const targets = rows.filter(isFaemaRow);
  const slice = limit ? targets.slice(0, limit) : targets;

  console.log(
    JSON.stringify(
      {
        faema: targets.length,
        processing: slice.length,
        dryRun,
        apply: apply && !dryRun,
        plp: plp.items.length,
      },
      null,
      2,
    ),
  );

  const stats = {
    updated: 0,
    wouldUpdate: 0,
    unchanged: 0,
    fetched: 0,
    noGallery: 0,
    noUrl: 0,
    errors: [],
  };
  const results = [];

  for (let i = 0; i < slice.length; i++) {
    const row = slice[i];
    const r = await processRow(row, plp, stats);
    if (r) results.push(r);
    if ((i + 1) % 10 === 0 || i + 1 === slice.length) {
      console.log(
        `[faema-gal] ${i + 1}/${slice.length} upd=${stats.updated} would=${stats.wouldUpdate} fetch=${stats.fetched} noUrl=${stats.noUrl} err=${stats.errors.length}`,
      );
    }
    if (delayMs) await sleep(delayMs);
  }

  if (apply && !dryRun && stats.updated > 0) {
    fs.writeFileSync(DEPT, JSON.stringify(rows), "utf8");
    console.log("[faema-gal] wrote kahve.json");
    const rebuild = spawnSync(process.execPath, ["scripts/rebuild-ekipmanlar-from-dept.mjs"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    if (rebuild.status !== 0) {
      console.error(rebuild.stderr || rebuild.stdout);
      throw new Error("rebuild failed");
    }
    console.log(rebuild.stdout.trim());
    const pdp = spawnSync("npm", ["run", "legacy-pdp:build"], {
      cwd: ROOT,
      encoding: "utf8",
      shell: true,
    });
    if (pdp.status !== 0) console.warn(pdp.stderr || pdp.stdout);
    else console.log("[faema-gal] legacy-pdp:build ok");
  }

  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  const report = {
    generatedAt: new Date().toISOString(),
    dryRun,
    stats: { ...stats, errors: stats.errors.slice(0, 40) },
    results,
  };
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2), "utf8");
  console.log(
    JSON.stringify(
      {
        report: path.relative(ROOT, REPORT),
        stats: { ...stats, errors: stats.errors.length },
        sample: results.filter((r) => r.changed).slice(0, 6),
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error("[faema-gal]", e);
  process.exit(1);
});
