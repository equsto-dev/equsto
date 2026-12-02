#!/usr/bin/env node
/**
 * Ana sayfa: role="tablist" içinde yalnızca role="tab" olmalı (Lighthouse agentic / axe aria-required-children).
 * "Tümünü gör" bağlantısı tablist dışına taşınır.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const p = resolve(dirname(fileURLToPath(import.meta.url)), "../lib/vitrin/bodies/index.ts");
let s = readFileSync(p, "utf8");

if (s.includes("eq-rail-tablist")) {
  console.log("zaten uygulanmış");
  process.exit(0);
}

const q = '\\"'; // dosyada HTML, JS string içinde kaçışlı
const open = `<div class=${q}eq-rail-tabs${q} role=${q}tablist${q}>`;
const i = s.indexOf(open);
if (i < 0) throw new Error("tablist bulunamadı");

const linkStart = s.indexOf(`<a class=${q}eq-home-band-link eq-rail-tabs-link${q}`, i);
const linkEnd = s.indexOf("</a>", linkStart) + 4;
const link = s.slice(linkStart, linkEnd);
if (linkStart < 0) throw new Error("link bulunamadı");

// link satırını (öndeki boşluk + \r\n ile birlikte) çıkar
const before = s.slice(0, linkStart).replace(/\\r\\n\s*$/, "");
s = before + s.slice(linkEnd);

s = s.replace(
  open,
  `<div class=${q}eq-rail-tabs${q}><div class=${q}eq-rail-tablist${q} role=${q}tablist${q}>`,
);

const endBtn = `data-i18n=${q}home.rail_tab_bestseller${q}>En Çok Satanlar</button>`;
if (!s.includes(endBtn)) throw new Error("buton sonu bulunamadı");
s = s.replace(endBtn, `${endBtn}\\r\\n          </div>\\r\\n            ${link}`);

writeFileSync(p, s);
console.log("ok");
