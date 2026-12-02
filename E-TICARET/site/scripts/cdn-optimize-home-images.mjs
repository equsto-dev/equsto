import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const CDN = "https://dqb0g8etbedva.cloudfront.net/";
const BUCKET = "equsto-assets";
const OUT = "tmp/imgopt";
const UPLOAD = process.argv.includes("--upload");
const enc = (k) => k.split("/").map(encodeURIComponent).join("/");

/** [kaynak anahtar (orijinal), çıktı anahtar, genişlik|null, kalite] */
const JOBS = [
  ["images/home/hero-yaz-kafe-bar.png", "images/home/hero-yaz-kafe-bar-o.webp", 1024, 62],
  ["images/home/hero-bar-vitrin.png", "images/home/hero-bar-vitrin-o.webp", 768, 60],
  ["images/home/hero-kafe-pastane-vitrin.png", "images/home/hero-kafe-pastane-vitrin-o.webp", 576, 60],
  ["images/home/hero-bar-cocktailstation-popcat-white.png", "images/home/hero-bar-cocktailstation-popcat-white-o.webp", 450, 80],
  ["images/home/hero-bar-cocktailstation.png", "images/home/hero-bar-cocktailstation-o.webp", 900, 74],
  ["images/home/hero-yer-sofrasi-bufe.png", "images/home/hero-yer-sofrasi-bufe-o.webp", 540, 62],
  ["images/pfos/proje-fabrikasi-mutfak-eskiz.png", "images/pfos/proje-fabrikasi-mutfak-eskiz-o.webp", 450, 74],
  ["images/pfos/proje-fabrikasi-bar-plan-eskiz.png", "images/pfos/proje-fabrikasi-bar-plan-eskiz-1024.webp", 1024, 74],
  ["images/imt300/imt300-2.png", "images/imt300/imt300-2-500.webp", 500, 80],
  ["images/pfos/pfos_gorsel-1200.jpeg", "images/pfos/pfos_gorsel-1200-o.webp", 800, 70],
  ["images/home/pop-cats/cm-hazirlik-makineleri.png", "images/home/pop-cats/cm-hazirlik-makineleri.webp", null, 84],
  ["images/home/pop-cats/cm-soguk-teshir-dolaplari.png", "images/home/pop-cats/cm-soguk-teshir-dolaplari.webp", null, 84],
  ["images/home/pop-cats/cm-cay-makineleri.png", "images/home/pop-cats/cm-cay-makineleri.webp", null, 84],
  ["images/home/pop-cats/cm-bulasikhane-ekipmanlari.png", "images/home/pop-cats/cm-bulasikhane-ekipmanlari.webp", null, 84],
  ["images/catalog/electrolux/391065/hero-1.jpg", "images/catalog/electrolux/391065/hero-1-w300.webp", 300, 78],
  ["images/catalog/ozti/web/ozti-9580-appia-3v.jpg", "images/catalog/ozti/web/ozti-9580-appia-3v-w300.webp", 300, 78],
  ["images/catalog/ozti/web/ozti-7865-n1-80903-20.jpg", "images/catalog/ozti/web/ozti-7865-n1-80903-20-w300.webp", 300, 78],
  ["images/catalog/inoksan/web/ino-bym052.jpg", "images/catalog/inoksan/web/ino-bym052-w300.webp", 300, 78],
];

async function get(key) {
  const r = await fetch(CDN + enc(key));
  return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
}

fs.mkdirSync(OUT, { recursive: true });
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7);
for (const [src, out, w, q] of JOBS) {
  if (ONLY && !out.includes(ONLY)) continue;
  const exists = await get(out);
  if (exists && !UPLOAD) { console.log("VAR (üzerine yazılmaz):", out); continue; }
  const buf = await get(src);
  if (!buf) { console.log("KAYNAK YOK:", src); continue; }
  const m = await sharp(buf).metadata();
  let img = sharp(buf);
  if (w && m.width > w) img = img.resize({ width: w });
  const o = await img.webp({ quality: q, effort: 6, alphaQuality: 90, smartSubsample: true }).toBuffer();
  const om = await sharp(o).metadata();
  const cur = await get(out.replace(/-o\.webp$|-w\d+\.webp$|-500\.webp$/, ".webp"));
  const file = path.join(OUT, out.replace(/\//g, "__"));
  fs.writeFileSync(file, o);
  console.log(out, `${m.width}x${m.height} ${Math.round(buf.length / 1024)}KB -> ${om.width}x${om.height} ${Math.round(o.length / 1024)}KB`, cur ? `(mevcut webp ${Math.round(cur.length / 1024)}KB)` : "");
  if (UPLOAD) {
    if (exists) { console.log("  ATLA: anahtar zaten var", out); continue; }
    execFileSync("aws", ["s3", "cp", file, `s3://${BUCKET}/${out}`, "--profile", "equsto", "--content-type", "image/webp", "--cache-control", "public, max-age=31536000, immutable", "--only-show-errors"], { stdio: "inherit" });
    console.log("  yüklendi");
  }
}
