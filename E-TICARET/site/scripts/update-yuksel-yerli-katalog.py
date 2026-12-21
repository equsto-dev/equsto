#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""YÜKSEL YERLİ 2025: liste fiyatı, görsel ve ürün açıklaması.

Soğutucu + dondurucu:
  liste × 0.40 × 1.067 × 1.10 × kur × 1.20
Diğer yerli (raf, araba, thermobox, filtre):
  liste × 0.40 × 1.10 × kur × 1.20

  python scripts/update-yuksel-yerli-katalog.py /path/to/YUKSEL-YERLI-2025.pdf
"""
from __future__ import annotations

import html
import json
import re
import sys
import urllib.request
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parents[1]
DEPT_DIR = ROOT / "public" / "data" / "dept"
IMG_DIR = ROOT / "public" / "images" / "catalog" / "yuksel"
WEB_DIR = IMG_DIR / "web"
ARABA_JSON = ROOT / "public/data/fiyat-listeleri/yuksel/2025-yerli/araba-fiyatlar.json"
THERMO_JSON = ROOT / "public/data/fiyat-listeleri/yuksel/2025-yerli/thermobox-fiyatlar.json"
WC_CACHE = Path("/tmp/yuksel-wc-products.json")
REPORT = ROOT / "scripts/data/yuksel-yerli-katalog-rapor.json"

PAY = 0.40
KAR = 0.10
OTV = 0.067
KDV = 20
UA = "Mozilla/5.0 (Equsto catalog; +https://equsto.com)"

# PDF sayfa 190 — ölçü sütunu liste fiyatı sanılmıştı.
FILTER_LIST_EUR = {
    "M0395050": 69.0,
    "M0394050": 56.0,
    "M0385050": 50.0,
}

WC_CATS = [
    35, 36, 42, 48, 49, 50, 52, 53, 54, 55, 57, 58, 59, 60,
    61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 78, 79,
]


def norm(value: object) -> str:
    text = str(value or "").upper().translate(str.maketrans("İĞÜŞÖÇ", "IGUSOC"))
    return re.sub(r"[^A-Z0-9]", "", text)


def parse_euro(value: object) -> float | None:
    text = str(value or "").strip().replace("€", "").replace(" ", "")
    if not text or text in {"-", "—"}:
        return None
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+", text):
        return float(text.replace(".", ""))
    text = text.replace(",", ".")
    try:
        number = float(text)
    except ValueError:
        return None
    return number if number > 0 else None


def fetch_kur() -> float:
    req = urllib.request.Request(
        "https://www.tcmb.gov.tr/kurlar/today.xml",
        headers={"User-Agent": "EQUSTO/1.0 (+https://equsto.com)"},
    )
    with urllib.request.urlopen(req, timeout=30) as res:
        xml = res.read().decode("utf-8", "replace")
    block = re.search(r'<Currency[^>]*Kod="EUR"[^>]*>([\s\S]*?)</Currency>', xml)
    if not block:
        raise SystemExit("TCMB EUR bloğu yok")
    rate = re.search(r"<BanknoteSelling>([\d.]+)</BanknoteSelling>", block.group(1))
    if not rate:
        raise SystemExit("TCMB EUR efektif satış yok")
    return float(rate.group(1))


def fmt_try(amount: int) -> str:
    return f"{amount:,}".replace(",", ".") + ",00"


def price_from_list(list_eur: float, with_otv: bool, kur: float) -> dict:
    net = list_eur * PAY
    if with_otv:
        net *= 1 + OTV
    net *= 1 + KAR
    net = round(net, 2)
    net_try = net * kur
    kdv_dahil = net_try * (1 + KDV / 100)
    fiyat_tl = int(round(kdv_dahil))
    return {
        "netEur": net,
        "fiyat_tl_net": int(round(net_try)),
        "fiyat_tl": fiyat_tl,
        "price": f"₺{fmt_try(fiyat_tl)} KDV dahil",
    }


def cell(row: list, idx: int) -> str:
    if idx >= len(row) or row[idx] is None:
        return ""
    return re.sub(r"\s+", " ", str(row[idx]).replace("\n", " ")).strip()


def parse_pdf_tables(doc: fitz.Document) -> dict[str, dict]:
    found: dict[str, dict] = {}
    for page_index, page in enumerate(doc):
        try:
            tables = page.find_tables().tables
        except Exception:
            continue
        for table in tables:
            raw = table.extract() or []
            if len(raw) < 2:
                continue
            header = [cell(raw[0], i).lower() for i in range(len(raw[0]))]
            price_idx = next((i for i, name in enumerate(header) if "fiyat" in name or "price" in name), None)
            model_idx = next((i for i, name in enumerate(header) if "model" in name or name.startswith("kod")), 0)
            if price_idx is None:
                continue
            labels = header
            for row in raw[1:]:
                model = cell(row, model_idx)
                if not model or model.lower() in {"temp.", "model", "kod / code"}:
                    continue
                suffix = cell(row, model_idx + 1)
                variant = ""
                if suffix.upper() in {"E", "EKO"} and not re.search(r"\d", suffix):
                    variant = suffix.upper()
                elif re.match(r"^(E|EKO)\b", suffix.upper()):
                    # "E -2/ +8" — varyant sıcaklık hücresine yapışmış.
                    variant = "EKO" if suffix.upper().startswith("EKO") else "E"
                    suffix = re.sub(r"^(EKO|E)\s*", "", suffix, flags=re.I)
                if variant:
                    model = f"{model}-{variant}"
                price = parse_euro(cell(row, price_idx))
                if price is None:
                    continue
                key = norm(model)
                if len(key) < 3:
                    continue
                specs = {}
                for i, label in enumerate(labels):
                    value = cell(row, i)
                    if variant and i == model_idx + 1:
                        value = suffix or value
                    if not value or i in {model_idx, price_idx}:
                        continue
                    if variant and i == model_idx + 1 and value.upper() in {"E", "EKO"}:
                        continue
                    specs[label] = value
                # Aynı kodun 430/E satırı, 304 ana modelin fiyatını ezmesin.
                if key in found and not variant:
                    continue
                found[key] = {
                    "model": model,
                    "price": price,
                    "page": page_index + 1,
                    "specs": specs,
                }
    return found


def turkish_features(page_text: str) -> list[str]:
    lines = []
    for raw in page_text.splitlines():
        line = re.sub(r"\s+", " ", raw).strip(" •\t")
        if len(line) < 12 or len(line) > 140:
            continue
        if re.search(r"[€$]|fiyat|price|http|scan me|okut beni", line, re.I):
            continue
        if not re.search(r"[çğıöşüÇĞİÖŞÜ]", line):
            continue
        if re.fullmatch(r"[\d\s./x×-]+", line):
            continue
        if line.lower() in {item.lower() for item in lines}:
            continue
        lines.append(line)
        if len(lines) >= 10:
            break
    return lines


def textify(value: str) -> str:
    text = value or ""
    text = re.sub(r"<style[\s\S]*?</style>", " ", text, flags=re.I)
    text = re.sub(r"<script[\s\S]*?</script>", " ", text, flags=re.I)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"</(p|li|tr|h\d|div)>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    return html.unescape(text)


def load_wc() -> list[dict]:
    if WC_CACHE.is_file() and WC_CACHE.stat().st_size > 1000:
        return json.loads(WC_CACHE.read_text(encoding="utf-8"))
    products = []
    seen = set()
    for cat in WC_CATS:
        url = f"https://www.yukselendustriyel.com/wp-json/wc/store/v1/products?category={cat}&per_page=100"
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=60) as res:
            rows = json.loads(res.read().decode("utf-8"))
        for row in rows:
            if row["id"] in seen:
                continue
            seen.add(row["id"])
            products.append(row)
    WC_CACHE.write_text(json.dumps(products, ensure_ascii=False), encoding="utf-8")
    return products


def wc_features(product: dict) -> list[str]:
    blob = textify(product.get("short_description") or "")
    if len(blob.strip()) < 40:
        blob = textify(product.get("description") or "")
    out = []
    for raw in blob.splitlines():
        line = re.sub(r"\s+", " ", raw).strip(" •\t")
        if len(line) < 12 or len(line) > 160:
            continue
        if re.search(r"^(model|sıcaklık|ölçü|fiyat|opsiyon)\b|@media", line, re.I):
            continue
        if re.fullmatch(r"[\d\sx×X./-]+", line):
            continue
        if line.count("x") >= 2 and not re.search(r"[A-Za-zÇĞİÖŞÜçğıöşü]{4,}", line):
            continue
        if not re.search(r"[A-Za-zÇĞİÖŞÜçğıöşü]", line):
            continue
        if line.lower() in {item.lower() for item in out}:
            continue
        out.append(line)
        if len(out) >= 10:
            break
    return out


def build_wc_index(products: list[dict]) -> list[tuple[str, dict]]:
    index = []
    for product in products:
        blob = norm(
            textify(product.get("description") or "")
            + " "
            + textify(product.get("short_description") or "")
            + " "
            + str(product.get("name") or "")
            + " "
            + str(product.get("slug") or "")
        )
        index.append((blob, product))
    return index


def match_wc(row: dict, index: list[tuple[str, dict]]) -> dict | None:
    keys = [
        norm(row.get("sku")),
        norm(row.get("model")),
        norm(row.get("yukselendustriyel_slug")),
        norm(row.get("yukselsatis_slug")),
    ]
    name_key = norm(row.get("name"))
    best = None
    best_score = 0
    for blob, product in index:
        score = 0
        for key in keys:
            if key and len(key) >= 4 and key in blob:
                score = max(score, len(key) + 20)
        slug = norm(product.get("slug"))
        if slug and slug in {norm(row.get("yukselendustriyel_slug")), norm(row.get("sku")), norm(row.get("yukselsatis_slug"))}:
            score = max(score, 40)
        if name_key and len(name_key) >= 10 and name_key[:18] in blob:
            score = max(score, 8)
        if score > best_score:
            best_score = score
            best = product
    return best if best_score >= 12 else None


def download(url: str, dest: Path) -> bool:
    if dest.is_file() and dest.stat().st_size > 3000:
        return True
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=45) as res:
            data = res.read()
        if len(data) < 3000:
            return False
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        return True
    except Exception:
        return False


def save_pdf_image(doc: fitz.Document, page_no: int, dest: Path) -> bool:
    if page_no < 1 or page_no > doc.page_count:
        return False
    page = doc[page_no - 1]
    best = None
    best_area = 0
    for info in page.get_image_info(xrefs=True):
        bbox = info["bbox"]
        area = max(0, bbox[2] - bbox[0]) * max(0, bbox[3] - bbox[1])
        if area > best_area and area >= 9000:
            best_area = area
            best = int(info["xref"])
    if not best:
        return False
    try:
        pix = fitz.Pixmap(doc, best)
        if pix.n - pix.alpha > 3:
            pix = fitz.Pixmap(fitz.csRGB, pix)
        dest.parent.mkdir(parents=True, exist_ok=True)
        pix.save(str(dest))
        return dest.is_file() and dest.stat().st_size > 1500
    except Exception:
        return False


def spec_label(label: str) -> str:
    mapping = {
        "sıcaklık(°c)": "Sıcaklık",
        "hacim(lt.)": "Hacim",
        "güç(w)": "Güç",
        "paslanmaz özelliği": "Paslanmaz",
        "ölçü(cm)": "Ölçü",
        "paket ölçüsü(cm)": "Paket ölçüsü",
        "ağırlık": "Ağırlık",
        "gn 1/4x100": "GN kapasitesi",
    }
    key = label.lower().strip()
    return mapping.get(key, label.strip().rstrip(":"))


def build_description(row: dict, pdf_hit: dict | None, features: list[str], kur: float, px: dict, with_otv: bool) -> tuple[str, str]:
    name = str(row.get("name") or "").strip()
    model = str(row.get("model") or row.get("sku") or "").strip()
    lead = f"{name}. Yüksel Endüstriyel yerli üretim katalog ürünüdür."
    lines = [name, "", lead, "", "Açıklama"]
    if features:
        lines.extend(f"• {item}" for item in features)
    else:
        lines.append("• Katalogdaki teknik değerler ve kullanım özellikleri aşağıdadır.")
    lines.extend(["", "Teknik özellikler", f"Model / kod: {model}"])
    if pdf_hit:
        for label, value in pdf_hit.get("specs", {}).items():
            pretty = spec_label(label)
            if pretty and value and pretty.lower() not in {"temp.", "capacity", "power", "stainless steeln", "net dimensions", "packing dimensions", "weight", "price"}:
                lines.append(f"{pretty}: {value}")
        lines.append(f"Katalog sayfası: {pdf_hit['page']}")
    elif row.get("specs"):
        seen = set()
        for raw in html.unescape(str(row.get("specs"))).splitlines():
            line = re.sub(r"\s+", " ", raw).strip()
            if not line or line == name or line in seen:
                continue
            if re.match(r"^(kaynak|liste fiyatı|equsto|kur|eşleşme|açıklama|teknik özellikler)\b", line, re.I):
                continue
            if line.startswith("• Katalogdaki teknik"):
                continue
            if line.startswith(":") or line.startswith("•"):
                line = line.lstrip(":• ").strip()
                if not line:
                    continue
                line = f"• {line}" if not line.lower().startswith("model") else line
            if ":" in line or line.startswith("•"):
                lines.append(line)
                seen.add(line)
    net_line = (
        f"Equsto net (%60 iskonto + %6.7 ÖTV + %10 kar, EUR): {px['netEur']:.2f}"
        if with_otv
        else f"Equsto net (satış %40 + %10 kar, EUR): {px['netEur']:.2f}"
    )
    lines.extend(
        [
            "",
            f"Liste fiyatı (EUR): {row['liste_fiyati_eur']}",
            net_line,
            f"Kur: 1 EUR = {kur} TRY (KDV %{KDV})",
            f"KDV dahil: ₺{fmt_try(px['fiyat_tl'])}",
        ]
    )
    specs = "\n".join(lines).strip()
    aciklama = lead + ("\n" + "\n".join(f"• {item}" for item in features) if features else "")
    return specs, aciklama


def is_yerli(row: dict) -> bool:
    kaynak = str(row.get("kaynak_fiyat_listesi") or row.get("kaynak") or "")
    return "yuksel-2025-yerli" in kaynak


def with_otv(row: dict, dept: str) -> bool:
    if dept == "sogutma.json":
        return True
    page = row.get("pdf_page") or row.get("page")
    try:
        page_n = int(page)
    except (TypeError, ValueError):
        return False
    return 29 <= page_n <= 112 and dept == "sogutma.json"


def dump_dept(path: Path, rows: list, original: str) -> None:
    pretty = original.lstrip().startswith("[\n")
    body = json.dumps(rows, ensure_ascii=False, indent=2 if pretty else None)
    if pretty or original.endswith("\n"):
        body += "\n"
    path.write_text(body, encoding="utf-8")


def main() -> None:
    pdf_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/yuksel-pdf/yuksel-2025-1.pdf")
    if not pdf_path.is_file():
        raise SystemExit(f"PDF yok: {pdf_path}")
    kur = fetch_kur()
    doc = fitz.open(pdf_path)
    pdf_models = parse_pdf_tables(doc)
    page_features = {i + 1: turkish_features(doc[i].get_text()) for i in range(doc.page_count)}
    araba = {norm(k): float(v) for k, v in json.loads(ARABA_JSON.read_text(encoding="utf-8")).items()}
    thermo = json.loads(THERMO_JSON.read_text(encoding="utf-8"))
    thermo_codes = {norm(k): float(v) for k, v in (thermo.get("by_code") or {}).items()}
    wc_index = build_wc_index(load_wc())

    report = {"kur": kur, "updated": 0, "images": 0, "described": 0, "price_fixes": [], "missing_price": []}

    for dept_path in sorted(DEPT_DIR.glob("*.json")):
        original = dept_path.read_text(encoding="utf-8")
        rows = json.loads(original)
        if not isinstance(rows, list):
            continue
        changed = False
        for row in rows:
            if not isinstance(row, dict) or not is_yerli(row):
                continue
            sku = str(row.get("sku") or row.get("model") or "")
            key = norm(sku)
            pdf_hit = pdf_models.get(key) or pdf_models.get(norm(row.get("model")))
            list_eur = None
            if key in FILTER_LIST_EUR:
                list_eur = FILTER_LIST_EUR[key]
            elif pdf_hit:
                list_eur = float(pdf_hit["price"])
            elif key in araba:
                list_eur = araba[key]
            elif key in thermo_codes:
                list_eur = thermo_codes[key]
            elif float(row.get("liste_fiyati_eur") or 0) > 0:
                list_eur = float(row["liste_fiyati_eur"])
            if not list_eur:
                report["missing_price"].append(sku)
                continue
            previous = float(row.get("liste_fiyati_eur") or 0)
            if previous and abs(previous - list_eur) > 0.05:
                report["price_fixes"].append({"sku": sku, "once": previous, "pdf": list_eur})
            row["liste_fiyati_eur"] = list_eur
            otv = with_otv(row, dept_path.name)
            px = price_from_list(list_eur, otv, kur)
            row["satis_eur_net"] = px["netEur"]
            row["satis_eur_indirimli"] = px["netEur"]
            row["fiyat_tl_net"] = px["fiyat_tl_net"]
            row["fiyat_tl"] = px["fiyat_tl"]
            row["price"] = px["price"]
            row["iskonto_oran"] = 60
            row["kar_oran"] = 10
            row["kur_eur_try"] = kur
            row["kdv_oran"] = KDV
            row["kaynak_fiyat_listesi"] = "yuksel-2025-yerli-pdf"
            row["fiyat_kaynak"] = "yuksel-2025-yerli-pdf"
            if otv:
                row["otv_oran"] = 6.7
            else:
                row.pop("otv_oran", None)
            if pdf_hit:
                row["page"] = pdf_hit["page"]
                row["pdf_page"] = pdf_hit["page"]

            wc = match_wc(row, wc_index)
            features = wc_features(wc) if wc else []
            page_no = int(row.get("pdf_page") or row.get("page") or (pdf_hit or {}).get("page") or 0)
            if len(features) < 3 and page_no:
                features = page_features.get(page_no) or features
            if len(features) < 2:
                prior = []
                for raw in html.unescape(str(row.get("specs") or "")).splitlines():
                    line = re.sub(r"\s+", " ", raw).strip(" :")
                    if len(line) < 8 or line == str(row.get("name") or ""):
                        continue
                    if re.match(r"^(kaynak|liste fiyatı|equsto|kur|model / kod)\b", line, re.I):
                        continue
                    prior.append(line)
                    if len(prior) >= 6:
                        break
                if prior:
                    features = prior
            specs, aciklama = build_description(row, pdf_hit, features, kur, px, otv)
            row["specs"] = specs
            row["aciklama"] = aciklama
            row["description"] = aciklama
            report["described"] += 1

            images = []
            if wc and wc.get("images"):
                for idx, image in enumerate(wc["images"][:2], start=1):
                    src = image.get("src")
                    if not src:
                        continue
                    ext = Path(src.split("?")[0]).suffix.lower() or ".jpg"
                    if ext == ".jpeg":
                        ext = ".jpg"
                    fname = f"yuksel-{norm(sku).lower() or 'urun'}_{idx}{ext}"
                    dest = WEB_DIR / fname
                    if download(src, dest):
                        images.append(f"images/catalog/yuksel/web/{fname}")
            if not images and page_no:
                fname = f"yuksel-{norm(sku).lower() or 'urun'}_1.jpg"
                dest = IMG_DIR / fname
                if save_pdf_image(doc, page_no, dest):
                    images.append(f"images/catalog/yuksel/{fname}")
            if images:
                row["images"] = images
                report["images"] += 1
            report["updated"] += 1
            changed = True
        if changed:
            dump_dept(dept_path, rows, original)
            print(f"[yuksel-katalog] yazıldı {dept_path.name}")

    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"[yuksel-katalog] güncellenen {report['updated']} görsel {report['images']} "
        f"açıklama {report['described']} fiyat düzeltme {len(report['price_fixes'])} kur {kur}"
    )
    for item in report["price_fixes"][:30]:
        print(f"  fiyat {item['sku']}: {item['once']} → {item['pdf']}")
    if report["missing_price"]:
        print("[yuksel-katalog] liste fiyatı yok:", ", ".join(report["missing_price"][:20]))


if __name__ == "__main__":
    main()
