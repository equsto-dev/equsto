/**
 * Şeffaf PNG zemini siyaha çökmüş JPEG'leri üreticiden yeniden alır,
 * alfa kanalını beyaza basar.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPT = path.join(ROOT, "public/data/dept");
const GAL = path.join(ROOT, "public/images/catalog/inoksan/galeri");
const UA = "Mozilla/5.0 (Equsto; +https://equsto.com)";

function productId(url) {
  const m = String(url || "").match(/\/urun\/(\d+)\//i);
  return m ? m[1] : "";
}

function galleryUrls(html, id) {
  const re = new RegExp(
    `https?:\\/\\/[^"'\\s>]*\\/imagesfolder\\/products\\/galeri\\/${id}\\/[^"'\\s>]+\\.(?:png|jpe?g|webp)`,
    "gi",
  );
  const uniq = [];
  for (const raw of html.match(re) || []) {
    const u = raw.replace(/&amp;/g, "&");
    if (!uniq.includes(u)) uniq.push(u);
  }
  uniq.sort((a, b) => {
    const na = Number((a.match(/-(\d+)\.(?:png|jpe?g|webp)$/i) || [])[1] || 0);
    const nb = Number((b.match(/-(\d+)\.(?:png|jpe?g|webp)$/i) || [])[1] || 0);
    return na - nb;
  });
  return uniq.slice(0, 4);
}

const idUrl = new Map();
for (const file of fs.readdirSync(DEPT)) {
  if (!file.endsWith(".json")) continue;
  const rows = JSON.parse(fs.readFileSync(path.join(DEPT, file), "utf8"));
  if (!Array.isArray(rows)) continue;
  for (const row of rows) {
    const url = String(row.inoksan_url || row.inoksan_shop_url || "").trim();
    const id = productId(url);
    if (id && !idUrl.has(id)) idUrl.set(id, url);
  }
}

const ids = fs.readdirSync(GAL).filter((name) => fs.statSync(path.join(GAL, name)).isDirectory());
console.log("[rewhite] klasor", ids.length, "url", idUrl.size);

async function mapPool(items, size, worker) {
  let idx = 0;
  async function run() {
    while (idx < items.length) await worker(items[idx++]);
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => run()));
}

let written = 0;
let failed = 0;
let checked = 0;
await mapPool(ids, 5, async (id) => {
  const page = idUrl.get(id);
  checked++;
  if (!page) {
    failed++;
    return;
  }
  try {
    const res = await fetch(page, { headers: { "User-Agent": UA }, redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const urls = galleryUrls(await res.text(), id);
    for (let i = 0; i < urls.length; i++) {
      const img = await fetch(urls[i], { headers: { "User-Agent": UA } });
      if (!img.ok) continue;
      const buf = Buffer.from(await img.arrayBuffer());
      const meta = await sharp(buf, { failOn: "none" }).metadata();
      const jpg = await sharp(buf, { failOn: "none" })
        .rotate()
        .flatten({ background: { r: 255, g: 255, b: 255 } })
        .resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 82, mozjpeg: true })
        .toBuffer();
      const dest = path.join(GAL, id, `${i + 1}.jpg`);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.writeFile(dest, jpg);
      written++;
      if (written === 1) console.log("[rewhite] ilk", id, "alpha", !!meta.hasAlpha, "ch", meta.channels);
    }
  } catch (e) {
    failed++;
    console.warn("[rewhite]", id, e.message);
  }
  if (checked % 40 === 0) console.log(`[rewhite] ${checked}/${ids.length} yazilan ${written}`);
});
console.log(JSON.stringify({ ids: ids.length, written, failed }));
