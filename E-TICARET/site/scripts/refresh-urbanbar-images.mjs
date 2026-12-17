#!/usr/bin/env node
/**
 * urbanbar.com /products.json → katalog görsel URL'lerini güncelle.
 * Fiyat, açıklama ve sınıflandırmaya dokunmaz.
 *
 *   node scripts/refresh-urbanbar-images.mjs
 *   node scripts/refresh-urbanbar-images.mjs --write
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pickUrbanBarPlpHoverUrl } from "./lib/urbanbar-plp-images.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB = path.join(ROOT, "scripts/data/urbanbar/urbanbar-web-catalog.json");
const BESOS = path.join(ROOT, "public/data/urbanbar-besos-catalog.json");
const BASE = "https://www.urbanbar.com";
const UA = "EqustoImport/1.0 (+https://equsto.com; urbanbar-images)";
const write = process.argv.includes("--write");

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function absUrl(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  if (s.startsWith("//")) return `https:${s}`;
  return s;
}

async function fetchJson(url, retries = 4) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i === retries - 1) throw e;
      await sleep(800 * (i + 1));
    }
  }
  throw new Error("fetchJson failed");
}

async function fetchAllProducts() {
  const all = [];
  let page = 1;
  while (true) {
    const url = `${BASE}/products.json?limit=250&page=${page}`;
    const data = await fetchJson(url);
    const chunk = data.products || [];
    all.push(...chunk);
    process.stdout.write(`  products.json p${page}: +${chunk.length} (toplam ${all.length})\n`);
    if (chunk.length < 250) break;
    page++;
    await sleep(350);
  }
  return all;
}

function imagesOf(product) {
  const urls = [];
  for (const im of product.images || []) {
    const src = absUrl(typeof im === "string" ? im : im?.src);
    if (src && !urls.includes(src)) urls.push(src);
  }
  return urls;
}

function sameList(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((u, i) => u === b[i]);
}

async function main() {
  console.log("Urban Bar görselleri çekiliyor…");
  const live = await fetchAllProducts();
  const byHandle = new Map();
  for (const p of live) {
    if (p.handle) byHandle.set(String(p.handle), imagesOf(p));
  }

  const web = JSON.parse(fs.readFileSync(WEB, "utf8"));
  let webChanged = 0;
  let webMissing = 0;
  for (const p of web.products || []) {
    const urls = byHandle.get(String(p.handle || ""));
    if (!urls?.length) {
      webMissing++;
      continue;
    }
    if (sameList(p.images, urls)) continue;
    p.images = urls;
    webChanged++;
  }
  web.imagesRefreshedAt = new Date().toISOString();

  const besos = JSON.parse(fs.readFileSync(BESOS, "utf8"));
  let besosChanged = 0;
  let besosMissing = 0;
  const seen = new Set();

  function patchProduct(p) {
    if (!p || typeof p !== "object" || !p.handle || !Array.isArray(p.imageUrls)) return;
    const key = p.handle;
    const urls = byHandle.get(String(key));
    if (!urls?.length) {
      if (!seen.has(key)) besosMissing++;
      seen.add(key);
      return;
    }
    const hover = pickUrbanBarPlpHoverUrl(urls, urls[0] || "") || undefined;
    const changed =
      p.imageUrl !== urls[0] || !sameList(p.imageUrls, urls) || (p.plpHoverImageUrl || undefined) !== hover;
    p.imageUrl = urls[0];
    p.imageUrls = urls.slice();
    if (hover) p.plpHoverImageUrl = hover;
    else delete p.plpHoverImageUrl;
    if (changed && !seen.has(key)) besosChanged++;
    seen.add(key);
  }

  function walk(node) {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const x of node) walk(x);
      return;
    }
    if (typeof node === "object") {
      if (node.handle && Array.isArray(node.imageUrls)) patchProduct(node);
      for (const v of Object.values(node)) walk(v);
    }
  }

  walk(besos);
  besos.imagesRefreshedAt = web.imagesRefreshedAt;

  console.log(`[urbanbar-images] web güncellenen ${webChanged}, canlıda yok ${webMissing}`);
  console.log(`[urbanbar-images] besos güncellenen ${besosChanged}, canlıda yok ${besosMissing}`);

  if (!write) {
    console.log("[urbanbar-images] dry-run — kaydetmek için --write");
    return;
  }

  fs.writeFileSync(WEB, JSON.stringify(web, null, 2) + "\n", "utf8");
  fs.writeFileSync(BESOS, JSON.stringify(besos, null, 2) + "\n", "utf8");
  console.log("[urbanbar-images] yazıldı");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
