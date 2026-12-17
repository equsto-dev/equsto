/**
 * Satılabilir ürünlerde eksik ölçü, kapasite ve gücü yalnızca üretici
 * kataloğu veya fiyat listesinden doldurur. Dolu alanın üzerine yazılmaz.
 * Cafemarkt / Mutbex metni kullanılmaz.
 *
 *   node scripts/apply-manufacturer-gap-facts.mjs --dry
 *   node scripts/apply-manufacturer-gap-facts.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DEPT = path.join(ROOT, "public/data/dept");
const DRY = process.argv.includes("--dry");

const oztiWeb = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/data/ozti-web-index.json"), "utf8")).byKod;
const atalayPdf = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/data/atalay-pdf-catalog-raw.json"), "utf8")).products;
const atalayWeb = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/data/atalay-web-index.json"), "utf8")).entries;
const atalayIthal = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/data/atalay-ithal-pdf-raw.json"), "utf8")).products;
const csaKart = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/data/csa-pdf-kart.json"), "utf8"));
const senoxPdf = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/data/senox/senox-pdf-catalog.json"), "utf8")).products;

function norm(s) {
  return String(s || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function priced(row) {
  return Number(row.fiyat_tl) > 0;
}

function hasDim(row) {
  if (String(row.olcu_etiket || "").trim()) return true;
  const o = row.olculer;
  if (!o || typeof o !== "object") return false;
  return [o.genislik_mm, o.derinlik_mm, o.yukseklik_mm, o.uzunluk_mm].some((n) => Number(n) >= 40);
}

function linesOf(row) {
  return Array.isArray(row.teknik_ozellikler) ? row.teknik_ozellikler.map(String) : [];
}

function hasLine(lines, re) {
  return lines.some((l) => re.test(String(l || "")));
}

function specMap(specs) {
  const out = {};
  for (const line of specs || []) {
    const idx = String(line).indexOf(":");
    if (idx <= 0) continue;
    out[String(line).slice(0, idx).trim()] = String(line).slice(idx + 1).trim();
  }
  return out;
}

function num(raw) {
  const m = String(raw || "").match(/(\d+(?:[.,]\d+)?)/);
  return m ? Number(m[1].replace(",", ".")) : 0;
}

function tripleFrom(text) {
  const m = String(text || "").match(/(\d+)\s*[xX×]\s*(\d+)\s*[xX×]\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function namePair(name) {
  const m = String(name || "").match(/(\d{2,4})\s*[*x×]\s*(\d{2,4})/i);
  if (!m) return null;
  return { a: Number(m[1]), b: Number(m[2]), cm: /\bcm\b/i.test(String(name || "")) };
}

function pairAgrees(name, g, d) {
  const pair = namePair(name);
  if (!pair) return true;
  if (pair.cm) return true;
  let a = pair.a;
  let b = pair.b;
  if (Math.max(a, b) <= 160 || Math.min(a, b) < 200) {
    a *= 10;
    b *= 10;
  }
  const near = (x, y) => Math.abs(x - y) <= 80;
  return (near(a, g) && near(b, d)) || (near(a, d) && near(b, g));
}

function writeDim(row, g, d, y) {
  const prev = row.olculer && typeof row.olculer === "object" && !Array.isArray(row.olculer) ? row.olculer : {};
  row.olculer = { ...prev, genislik_mm: g, derinlik_mm: d, yukseklik_mm: y };
  if (!String(row.olcu_etiket || "").trim()) row.olcu_etiket = `${g}×${d}×${y} mm`;
  const lines = linesOf(row);
  if (!hasLine(lines, /^(ölçü|olcu|ebat)/i)) {
    row.teknik_ozellikler = lines.concat([`Ölçü: ${g}×${d}×${y} mm`]);
  }
}

function addFact(row, line, re) {
  const lines = linesOf(row);
  if (hasLine(lines, re)) return false;
  row.teknik_ozellikler = lines.concat([line]);
  return true;
}

const oztiBy = new Map();
for (const [kod, rec] of Object.entries(oztiWeb || {})) oztiBy.set(norm(kod), rec);

const atalayBy = new Map();
for (const rec of atalayPdf || []) {
  const key = norm(rec.model);
  if (key && !atalayBy.has(key)) atalayBy.set(key, rec);
}

const atalayWebBy = new Map();
for (const rec of atalayWeb || []) {
  const title = String(rec.title || "");
  const model = title.split(/\s+/)[0] || "";
  const key = norm(model);
  if (key && !atalayWebBy.has(key)) atalayWebBy.set(key, rec);
}

const ithalBy = new Map();
for (const rec of atalayIthal || []) {
  const key = norm(rec.model);
  if (key && !ithalBy.has(key)) ithalBy.set(key, rec);
}

const senoxBy = new Map();
for (const rec of senoxPdf || []) {
  const key = norm(rec.model);
  if (key && !senoxBy.has(key)) senoxBy.set(key, rec);
}

function oztiFacts(row) {
  const rec = oztiBy.get(norm(row.sku)) || oztiBy.get(norm(row.model));
  if (!rec) return null;
  const sm = specMap(rec.specs);
  const en = num(sm["En (mm)"]);
  const boy = num(sm["Boy (mm)"]);
  const yuk = num(sm["Yükseklik (mm)"]);
  const out = { source: "ozti-web", dim: null, capacity: "", power: "" };
  if (en >= 40 && boy >= 40 && yuk >= 40 && pairAgrees(row.name, boy, en)) {
    out.dim = [boy, en, yuk];
  }
  const cap = String(sm.Kapasite || "").replace(/\s+/g, " ").trim();
  if (cap && cap.length <= 40 && !/^(yok|-)$/i.test(cap)) out.capacity = cap;
  for (const key of ["Elektrik Gücü", "Gaz Gücü", "Güç"]) {
    const raw = String(sm[key] || "");
    if (/\d/.test(raw) && /(kW|W)\b/i.test(raw)) {
      out.power = raw.replace(/\s+/g, " ").trim();
      break;
    }
  }
  return out;
}

function atalayYerliFacts(row) {
  const rec = atalayBy.get(norm(row.sku)) || atalayBy.get(norm(row.model));
  if (!rec) return null;
  const trips = [];
  for (const field of rec.raw_fields || []) {
    const t = tripleFrom(field);
    if (t) trips.push(t);
  }
  const out = { source: "atalay-pdf", dim: null, capacity: "", power: "" };
  let net = null;
  if (trips.length >= 2 && trips[1].every((n, i) => n >= trips[0][i]) && Math.min(...trips[0]) >= 40) net = trips[0];
  else if (trips.length === 1 && /mm/i.test((rec.raw_fields || []).join(" ")) && Math.min(...trips[0]) >= 40) net = trips[0];
  if (net) {
    const web = atalayWebBy.get(norm(row.sku)) || atalayWebBy.get(norm(String(row.model || "").replace(/\s+/g, "")));
    const webLine = (web?.specs || []).find((s) => /^ölçü/i.test(String(s)));
    const webTrip = webLine ? tripleFrom(webLine) : null;
    if (!webTrip || webTrip.every((n, i) => n === net[i])) out.dim = net;
  }
  const powers = (rec.raw_fields || []).map(String).filter((f) => /^\d+(?:[.,]\d+)?\s*kW$/i.test(f.trim()));
  if (powers.length === 1) out.power = powers[0].replace(/\s+/g, " ");
  return out;
}

function atalayIthalFacts(row) {
  const rec = ithalBy.get(norm(row.model)) || ithalBy.get(norm(row.sku));
  if (!rec) return null;
  const trips = [];
  for (const field of rec.raw_fields || []) {
    if (!/mm/i.test(String(field))) continue;
    const t = tripleFrom(field);
    if (t) trips.push(t);
  }
  const out = { source: "atalay-ithal-pdf", dim: null, capacity: "", power: "" };
  if (trips.length >= 2 && trips[1].every((n, i) => n >= trips[0][i]) && Math.min(...trips[0]) >= 40) out.dim = trips[0];
  else if (trips.length === 1 && Math.min(...trips[0]) >= 40) out.dim = trips[0];
  const watts = [];
  for (const field of rec.raw_fields || []) {
    const text = String(field);
    if (/rpm|rph|-/i.test(text) && /\d\s*-\s*\d/.test(text)) continue;
    const m = text.match(/(?:^|\/\s*)(\d+(?:[.,]\d+)?)\s*W\s*$/i);
    if (m && !/\d\s*-\s*\d+\s*W/i.test(text)) watts.push(`${m[1]} W`);
  }
  if (watts.length === 1) out.power = watts[0];
  const litres = (rec.raw_fields || [])
    .map(String)
    .filter((f) => /^\d+(?:[.,]\d+)?\s*(lt|l)\.?$/i.test(f.trim()));
  if (litres.length === 1) out.capacity = litres[0].replace(/\s+/g, " ").replace(/\.+$/, "").trim();
  return out;
}

function csaFacts(row) {
  const rec = csaKart[String(row.sku || "")] || csaKart[String(row.model || "")];
  if (!rec || !rec.olcu) return null;
  const t = tripleFrom(rec.olcu);
  if (!t) return null;
  const code = String(row.sku || row.model || "");
  const unit = code.startsWith("CS.") || Math.max(...t) < 100 ? "cm" : "mm";
  const mm = unit === "cm" ? t.map((n) => n * 10) : t;
  if (Math.min(...mm) < 40) return null;
  const pair = namePair(row.name);
  if (pair && !pair.cm) {
    const a = pair.a;
    const b = pair.b;
    const src = unit === "cm" ? t : mm;
    const near = (x, y) => Math.abs(x - y) <= 2;
    if (!((near(a, src[0]) && near(b, src[1])) || (near(a, src[1]) && near(b, src[0])))) return null;
  }
  return { source: "csa-pdf", dim: mm, capacity: "", power: "" };
}

function senoxFacts(row) {
  const keys = [norm(row.model), norm(String(row.sku || "").replace(/^118\./, "")), norm(row.sku)];
  const rec = keys.map((k) => senoxBy.get(k)).find(Boolean);
  const sp = rec && rec.specs;
  if (!sp) return null;
  const g = Number(sp.genislik_mm);
  const d = Number(sp.derinlik_mm);
  const y = Number(sp.yukseklik_mm);
  if (!(g >= 40 && d >= 20 && y >= 20)) return null;
  const ebat = tripleFrom(sp.ebat_mm);
  if (ebat && (ebat[0] !== g || ebat[1] !== d || ebat[2] !== y)) return null;
  const blob = `${row.name || ""}\n${row.description || ""}\n${row.specs || ""}\n${row.aciklama || ""}`;
  const said = [...blob.matchAll(/(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(cm|mm)/gi)];
  const want = [g, d, y].slice().sort((a, b) => a - b);
  for (const m of said) {
    const nums = [m[1], m[2], m[3]].map((n) => Number(n.replace(",", ".")));
    const mm = (m[4].toLowerCase() === "cm" ? nums.map((n) => n * 10) : nums).slice().sort((a, b) => a - b);
    if (mm.some((n, i) => Math.abs(n - want[i]) > 15)) return null;
  }
  return { source: "senox-pdf", dim: [g, d, y], capacity: "", power: sp.guc_kw ? `${String(sp.guc_kw).replace(".", ",")} kW` : "" };
}

function objectSpans(raw) {
  const spans = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === "\"") inStr = false;
      continue;
    }
    if (ch === "\"") inStr = true;
    else if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0 && start >= 0) spans.push([start, i + 1]);
    }
  }
  return spans;
}

function patchMinified(raw, items) {
  const spans = objectSpans(raw);
  if (spans.length !== items.length) throw new Error("minified catalog row count mismatch");
  let out = "[";
  for (let i = 0; i < items.length; i++) {
    if (i) out += ",";
    const before = raw.slice(spans[i][0], spans[i][1]);
    const parsed = JSON.parse(before);
    out += JSON.stringify(parsed) === JSON.stringify(items[i]) ? before : JSON.stringify(items[i]);
  }
  out += "]";
  if (raw.endsWith("\n")) out += "\n";
  return out;
}

function factsFor(row) {
  const src = String(row.kaynak_fiyat_listesi || "");
  const brand = String(row.brand || "");
  if (src === "ozti-fiyat-listesi-2025") return oztiFacts(row);
  if (src === "atalay-2025-yerli-pdf") return atalayYerliFacts(row);
  if (src === "atalay-2026-ithal") return atalayIthalFacts(row);
  if (src === "csa-katalog-2025") return csaFacts(row);
  if (src.startsWith("senox-pdf")) return senoxFacts(row);
  return null;
}

const stats = { scanned: 0, matched: 0, olcu: 0, kapasite: 0, guc: 0, skippedName: 0 };
const samples = [];

const files = fs.readdirSync(DEPT).filter((f) => f.endsWith(".json") && !f.endsWith("_items.json") && !f.includes("brema"));

for (const file of files) {
  const fp = path.join(DEPT, file);
  const raw = fs.readFileSync(fp, "utf8");
  const pretty = raw.startsWith("[\n");
  const items = JSON.parse(raw);
  if (!Array.isArray(items)) continue;
  let dirty = false;
  for (const row of items) {
    if (!row || !priced(row)) continue;
    stats.scanned++;
    const facts = factsFor(row);
    if (!facts) continue;
    stats.matched++;
    let changed = false;
    if (!hasDim(row) && facts.dim) {
      writeDim(row, facts.dim[0], facts.dim[1], facts.dim[2]);
      stats.olcu++;
      changed = true;
    } else if (!hasDim(row) && namePair(row.name) && !namePair(row.name).cm && facts.source === "ozti-web") {
      stats.skippedName++;
    }
    if (facts.capacity && addFact(row, `Kapasite: ${facts.capacity}`, /kapasite\s*:/i)) {
      stats.kapasite++;
      changed = true;
    }
    if (facts.power && addFact(row, `Güç: ${facts.power}`, /g[uü][çc]\s*:/i)) {
      const kw = facts.power.match(/(\d+(?:[.,]\d+)?)\s*kW/i);
      if (kw) {
        const prev = row.olculer && typeof row.olculer === "object" && !Array.isArray(row.olculer) ? row.olculer : {};
        if (!(Number(prev.guc_kw) > 0)) row.olculer = { ...prev, guc_kw: Number(kw[1].replace(",", ".")) };
      }
      stats.guc++;
      changed = true;
    }
    if (changed) {
      dirty = true;
      if (samples.length < 12) {
        samples.push({
          sku: row.sku,
          source: facts.source,
          olcu: row.olcu_etiket || "",
          name: String(row.name || "").slice(0, 64),
        });
      }
    }
  }
  if (dirty && !DRY) {
    fs.writeFileSync(fp, pretty ? JSON.stringify(items, null, 2) + "\n" : patchMinified(raw, items));
  }
}

console.log(JSON.stringify(stats, null, 2));
for (const s of samples) console.log(JSON.stringify(s));
if (DRY) console.log("dry — yazılmadı");
