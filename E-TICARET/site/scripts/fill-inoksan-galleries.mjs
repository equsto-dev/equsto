/**
 * İnoksan ürün sayfasındaki galeri fotoğraflarını vitrine yazar.
 * Aynı kareden kırpıntı üretmez. En fazla 4 farklı kare.
 *
 *   node scripts/fill-inoksan-galleries.mjs
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPT = path.join(ROOT, "public/data/dept");
const UA = "Mozilla/5.0 (Equsto; +https://equsto.com)";
const MAX = 4;
const CONCURRENCY = 5;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function productId(url) {
  const m = String(url || "").match(/\/urun\/(\d+)\//i);
  return m ? m[1] : "";
}

function galleryUrls(html, id) {
  const re = new RegExp(
    `https?:\\/\\/[^"'\\s>]*\\/imagesfolder\\/products\\/galeri\\/${id}\\/[^"'\\s>]+\\.(?:png|jpe?g|webp)`,
    "gi",
  );
  const found = html.match(re) || [];
  const uniq = [];
  for (const raw of found) {
    const u = raw.replace(/&amp;/g, "&");
    if (!uniq.includes(u)) uniq.push(u);
  }
  uniq.sort((a, b) => {
    const na = Number((a.match(/-(\d+)\.(?:png|jpe?g|webp)$/i) || [])[1] || 0);
    const nb = Number((b.match(/-(\d+)\.(?:png|jpe?g|webp)$/i) || [])[1] || 0);
    return na - nb;
  });
  return uniq.slice(0, MAX);
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, "Accept-Language": "tr-TR,tr;q=0.9" },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function download(url, dest) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) return false;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 2500) return false;
  const jpg = await sharp(buf, { failOn: "none" })
    .rotate()
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
  if (jpg.length < 2500) return false;
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const jpgDest = dest.replace(/\.png$/i, ".jpg");
  await fsp.writeFile(jpgDest, jpg);
  return true;
}

function extOf(url) {
  const m = String(url).match(/\.(png|jpe?g|webp)(?:\?|$)/i);
  const e = (m ? m[1] : "png").toLowerCase();
  return e === "jpeg" ? "jpg" : e;
}

function serialize(raw, rows) {
  const pretty = raw.startsWith("[\n") || raw.startsWith("[\r\n");
  const nl = raw.includes("\r\n") ? "\r\n" : "\n";
  const body = pretty ? JSON.stringify(rows, null, 2) : JSON.stringify(rows);
  return body.replace(/\n/g, nl) + (raw.endsWith("\n") || raw.endsWith("\r\n") ? nl : "");
}

const htmlCache = new Map();

async function galleryFor(url) {
  const id = productId(url);
  if (!id) return [];
  if (htmlCache.has(id)) return htmlCache.get(id);
  const html = await fetchText(url);
  const list = galleryUrls(html, id);
  htmlCache.set(id, list);
  return list;
}

async function mapPool(items, size, worker) {
  let idx = 0;
  async function run() {
    while (idx < items.length) {
      const i = idx++;
      await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => run()));
}

const packs = [];
for (const file of fs.readdirSync(DEPT).sort()) {
  if (!file.endsWith(".json") || file.includes("_items")) continue;
  const abs = path.join(DEPT, file);
  const raw = fs.readFileSync(abs, "utf8");
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) continue;
  packs.push({ file, abs, raw, rows });
}

const jobs = [];
for (const pack of packs) {
  for (const row of pack.rows) {
    const url = String(row.inoksan_url || row.inoksan_shop_url || "").trim();
    if (!url || !productId(url)) continue;
    const n = Array.isArray(row.images) ? row.images.filter(Boolean).length : 0;
    if (n >= MAX) continue;
    jobs.push({ pack, row, url });
  }
}

const byId = new Map();
for (const job of jobs) {
  const id = productId(job.url);
  if (!byId.has(id)) byId.set(id, job.url);
}
console.log(`[inoksan-galeri] ürün ${jobs.length}, sayfa ${byId.size}`);

let fetched = 0;
let failed = 0;
await mapPool([...byId.entries()], CONCURRENCY, async ([id, url]) => {
  try {
    await galleryFor(url);
    fetched++;
  } catch (e) {
    failed++;
    htmlCache.set(id, []);
    console.warn("[inoksan-galeri] sayfa", id, e.message);
  }
  if ((fetched + failed) % 40 === 0) {
    console.log(`[inoksan-galeri] sayfa ${fetched + failed}/${byId.size}`);
  }
  await sleep(40);
});

let updated = 0;
let downloaded = 0;
const dirty = new Set();

for (const job of jobs) {
  const id = productId(job.url);
  const urls = htmlCache.get(id) || [];
  if (urls.length < 2) continue;
  const rels = [];
  for (let i = 0; i < urls.length; i++) {
    const rel = `images/catalog/inoksan/galeri/${id}/${i + 1}.jpg`;
    const dest = path.join(ROOT, "public", rel);
    if (!fs.existsSync(dest) || fs.statSync(dest).size < 2500) {
      const ok = await download(urls[i], dest);
      if (!ok) continue;
      downloaded++;
    }
    rels.push(rel);
    if (rels.length >= MAX) break;
  }
  if (rels.length < 2) continue;
  job.row.images = rels;
  job.row.image = rels[0];
  updated++;
  dirty.add(job.pack);
}

for (const pack of dirty) {
  fs.writeFileSync(pack.abs, serialize(pack.raw, pack.rows));
  console.log("[inoksan-galeri] yazıldı", pack.file);
}

console.log(
  JSON.stringify({ pages: byId.size, fetched, failed, updated, downloaded }, null, 2),
);
