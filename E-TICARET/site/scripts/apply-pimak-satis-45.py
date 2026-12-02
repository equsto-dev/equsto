# -*- coding: utf-8 -*-
"""Pimak 27-27-030426 liste EUR → satış = listenin %55'i + KDV %20.

Boğaziçi, Dampak ve Gastrolley ayrı marka. Ürün adında Pimak yazılmaz.
Katalogda olup sitede olmayan kodlar scripts/data/pimak-eksik.json dosyasına yazılır.
Cafemarkt görseli olan eşleşen ürünlerde üretici sitesindeki fotoğraf kullanılır.
"""
from __future__ import annotations

import json
import re
import ssl
import urllib.request
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from urllib.parse import quote, urlsplit, urlunsplit

ROOT = Path(__file__).resolve().parent.parent
DEPT = ROOT / "public/data/dept"
PRICE_PATH = ROOT / "scripts/data/pimak-fiyat.json"
MANIFEST = Path(r"C:\D Disk\EQUSTO-ONE\repo\PFOS\veri\pimak\products-tr.json")
EN_PATH = ROOT / "public/data/i18n/products-en-by-id.json"
IMG_DIR = ROOT / "public/images/catalog/pimak/web"
REPORT = ROOT / "scripts/data/pimak-eksik.json"
KDV = Decimal("1.20")
SATIS = Decimal("0.55")
UA = "Mozilla/5.0 (compatible; EqustoCatalog/1.0)"
CTX = ssl.create_default_context()

PIMAK_WORD = re.compile(r"(?i)(?<![0-9A-Za-z])p[iıİI]mak(?![0-9A-Za-z])")
FAMILY = re.compile(r"pimak|bo[gğ]azi[cç]i|dampak|gastrolley", re.I)
DIM = re.compile(r"^(\d+[X×]\d+|R?134A|\d+MM|\d+LT)$", re.I)
PRICE_SPEC = re.compile(
    r"^(Kaynak fiyat|Equsto |Liste fiyatı|Cafemarkt:|Kur:|Bayi |Satış EUR|Satış:|Kaynak:|Ürün kodu:|KDV dahil:).*$",
    re.I,
)

DONER_NG = {
    "D05.M73": "Ekonomik Döner Ocağı, 2 Radyanlı, Doğalgazlı",
}


def norm(s: str) -> str:
    s = str(s or "").upper().strip().replace("İ", "I").replace("ı", "I")
    s = re.sub(r"\s+", "", s)
    s = re.sub(r"^\d{3}\.", "", s)
    return s


def key(s: str) -> str:
    s = norm(s).replace("/", ".").replace("-", ".")
    return re.sub(r"\.+", ".", s).strip(".")


def key0(s: str) -> str:
    return key(s).replace("O", "0")


def compact(s: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", key0(s))


BOGAZICI_PREFIX = (
    "BPKM",
    "BSZK",
    "BHKT",
    "BKTB",
    "BKTA",
    "BKM",
    "BHY",
    "BSH",
    "BKT",
    "BTM",
    "BKB",
    "BKS",
    "BKK",
    "BDH",
    "BZK",
    "BKD",
    "BTK",
    "BHA",
    "BPS",
    "BPD",
    "BSA",
    "BSU",
    "BSD",
    "BED",
    "BM",
)


def money(n: Decimal) -> Decimal:
    return n.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def lira(n: Decimal) -> int:
    return int(n.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def fmt_try(n: int) -> str:
    return "₺" + f"{int(n):,}".replace(",", ".") + ",00"


def strip_pimak(name: str) -> str:
    s = PIMAK_WORD.sub("", str(name or ""))
    s = re.sub(r"\s{2,}", " ", s)
    s = re.sub(r"\s+,", ",", s)
    return s.strip(" ,.-")


def brand_of(code: str, page: int) -> str:
    c = norm(code)
    f = re.sub(r"[^A-Z0-9]", "", c)
    if c.startswith("PIMAK.") or c.startswith("PMK-") or c.startswith("PMK."):
        return "Pimak"
    if c.startswith("G.") or (155 <= page <= 170 and (c.startswith("G") or c.startswith("FC-") or c.startswith("PDB"))):
        return "Gastrolley"
    if f.startswith("22") and 132 <= page <= 153:
        return "Dampak"
    if 103 <= page <= 129 and f.startswith("B"):
        return "Boğaziçi"
    if DIM.match(c) or re.fullmatch(r"\d+X\d+X\d+.*", c):
        return ""
    return "Pimak"


def in_family(row: dict) -> bool:
    if FAMILY.search(str(row.get("brand") or "")):
        return True
    if str(row.get("id") or "").startswith("pimak__"):
        return True
    return str(row.get("kaynak") or "") == "pimak"


def fetch_kur() -> tuple[Decimal, str]:
    req = urllib.request.Request(
        "https://www.tcmb.gov.tr/kurlar/today.xml",
        headers={"User-Agent": UA},
    )
    xml = urllib.request.urlopen(req, timeout=30, context=CTX).read().decode("utf-8", "replace")
    tarih = re.search(r'Tarih="([^"]+)"', xml)
    block = re.search(r'Kod="EUR"[^>]*>([\s\S]*?)</Currency>', xml)
    if not block:
        raise SystemExit("TCMB EUR bulunamadı")
    selling = re.search(r"<BanknoteSelling>([\d.]+)</BanknoteSelling>", block.group(1))
    if not selling:
        raise SystemExit("TCMB BanknoteSelling yok")
    return Decimal(selling.group(1)), (tarih.group(1) if tarih else "")


def quote_url(url: str) -> str:
    parts = urlsplit(url)
    path = quote(parts.path, safe="/%")
    return urlunsplit((parts.scheme, parts.netloc, path, parts.query, parts.fragment))


def load_photos() -> dict[str, str]:
    out: dict[str, str] = {}
    if not MANIFEST.exists():
        return out
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    for p in data.get("products") or []:
        url = str(p.get("gorsel") or "").strip()
        code = p.get("urunKodu")
        if not url or not code:
            continue
        out.setdefault(key(code), url)
        out.setdefault(key0(code), url)
    return out


def download_photo(code: str, url: str) -> str | None:
    safe = re.sub(r"[^a-z0-9]+", "-", key0(code).lower()).strip("-")
    dest = IMG_DIR / f"{safe}.jpg"
    if dest.exists() and dest.stat().st_size > 4000:
        return f"images/catalog/pimak/web/{dest.name}"
    try:
        req = urllib.request.Request(quote_url(url), headers={"User-Agent": UA})
        raw = urllib.request.urlopen(req, timeout=40, context=CTX).read()
    except Exception as e:
        print("IMG FAIL", code, e)
        return None
    if len(raw) < 4000 or raw[:2] not in (b"\xff\xd8", b"\x89P") and raw[:4] != b"RIFF":
        print("IMG SKIP", code, len(raw))
        return None
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(raw)
    return f"images/catalog/pimak/web/{dest.name}"


def _one(bucket, k):
    rows = bucket.get(k) or []
    uniq = []
    seen = set()
    for row in rows:
        if row["code"] in seen:
            continue
        seen.add(row["code"])
        uniq.append(row)
    return uniq[0] if len(uniq) == 1 else None


def lookup(indexes, raw: str):
    by_key, by_key0, by_compact = indexes
    k = key(raw)
    hit = _one(by_key, k)
    if hit:
        return hit
    hit = _one(by_key0, key0(raw))
    if hit:
        return hit
    base = re.sub(r"(\.)?LPG$", "", k, flags=re.I)
    if base != k:
        hit = _one(by_key, base) or _one(by_key0, base.replace("O", "0"))
        if hit:
            return hit
    c = compact(raw)
    hit = _one(by_compact, c)
    if hit:
        return hit
    if c.startswith("22"):
        hit = _one(by_compact, c[2:])
        if hit:
            return hit
    else:
        hit = _one(by_compact, "22" + c)
        if hit:
            return hit
    # 220 V / 380 V site split: BHY.10.01 → BHY.10
    volt = re.sub(r"(\.0[12])$", "", k)
    if volt != k:
        hit = _one(by_key, volt) or _one(by_compact, compact(volt))
        if hit:
            return hit
    # PI6/M16KB sitede P6.M16.KB diye duruyor
    if c.startswith("P") and not c.startswith("PI"):
        hit = _one(by_compact, "PI" + c[1:])
        if hit:
            return hit
    return None


def patch_specs(row: dict, name: str, px: dict) -> str:
    old = str(row.get("specs") or "")
    lines = []
    for ln in old.splitlines():
        s = ln.strip()
        if not s or PRICE_SPEC.match(s):
            continue
        s = strip_pimak(s)
        if not s or s == name:
            continue
        lines.append(s)
    while lines and not lines[0].strip():
        lines.pop(0)
    block = [
        name,
        "",
        f"Ürün kodu: {row.get('sku') or row.get('model') or ''}",
        f"Liste fiyatı (EUR): {px['liste']}",
        f"Satış: listenin %55'i → {px['satis']} EUR",
        f"Kur: 1 EUR = {px['kur']} TRY (KDV %20)",
        f"KDV dahil: {fmt_try(px['fiyat'])}",
        "Kaynak: pimak 27-27-030426",
    ]
    body = "\n".join(lines).strip()
    return "\n".join(block) + (("\n\n" + body) if body else "")


def looks_bogazici(row: dict) -> bool:
    for field in ("sku", "model", "urun_kodu", "marka_urun_kodu"):
        c = compact(str(row.get(field) or ""))
        if not c:
            continue
        for pfx in BOGAZICI_PREFIX:
            if c.startswith(pfx):
                return True
    return False


def polish_identity(row: dict) -> bool:
    changed = False
    if str(row.get("brand") or "") == "Pimak" and looks_bogazici(row):
        row["brand"] = "Boğaziçi"
        row["oem_brand"] = "Boğaziçi"
        row["marka_kodu"] = "BOGAZICI"
        changed = True
    name = strip_pimak(str(row.get("name") or ""))
    if name and name != row.get("name"):
        row["name"] = name
        changed = True
    if isinstance(row.get("keywords"), list):
        nxt = [strip_pimak(str(k)) or str(k) for k in row["keywords"]]
        if nxt != row["keywords"]:
            row["keywords"] = nxt
            changed = True
    return changed


def apply_row(row: dict, item: dict, kur: Decimal, photos: dict[str, str]) -> dict:
    liste = Decimal(str(item["liste"]))
    satis = money(liste * SATIS)
    net = lira(satis * kur)
    fiyat = lira(Decimal(net) * KDV)
    brand = item["brand"] or "Pimak"
    sku = str(row.get("sku") or "")
    name = DONER_NG.get(sku) or strip_pimak(str(row.get("name") or ""))
    if not name:
        name = str(row.get("name") or sku)
    row["brand"] = brand
    row["oem_brand"] = brand
    if brand != "Pimak":
        row["marka_kodu"] = {
            "Boğaziçi": "BOGAZICI",
            "Dampak": "DAMPAK",
            "Gastrolley": "GASTROLLEY",
        }.get(brand, row.get("marka_kodu"))
    row["name"] = name
    if isinstance(row.get("keywords"), list):
        row["keywords"] = [strip_pimak(str(k)) or str(k) for k in row["keywords"]]
        if name not in row["keywords"]:
            row["keywords"].append(name)
    px = {
        "liste": format(liste, "f"),
        "satis": format(satis, "f"),
        "kur": format(kur, "f"),
        "fiyat": fiyat,
    }
    row["liste_fiyati_eur"] = float(liste)
    row["satis_fiyati_eur"] = float(satis)
    row["satis_eur_indirimli"] = float(satis)
    row["satis_oran"] = 0.55
    row["iskonto_oran"] = 45
    row["kur_eur_try"] = float(kur)
    row["kdv_oran"] = 20
    row["fiyat_tl_net"] = net
    row["fiyat_tl"] = fiyat
    row["price"] = f"{fmt_try(fiyat)} KDV dahil"
    row["para_birimi"] = "EUR"
    row["fiyat_kaynak"] = "pimak-katalog-55"
    row["kaynak_fiyat_listesi"] = "pimak-27-27-030426"
    row["fiyat_bekleniyor"] = False
    for drop in (
        "alis_fiyati_eur",
        "alis_fiyati",
        "odeme_carpani",
        "equsto_kar_oran",
        "ekstra_iskonto_oran",
        "cafemarkt_fiyat_kdv_dahil",
        "cafemarkt_fiyat_equsto_kdv_dahil",
        "cafemarkt_indirim_oran",
        "fiyat_havale_tl",
        "havale_iskonto_oran",
        "fiyat_tl_override",
        "fiyat_tl_formul",
    ):
        row.pop(drop, None)
    row["specs"] = patch_specs(row, name, px)
    imgs = row.get("images") or []
    current = str((imgs[0] if imgs else row.get("image")) or "")
    if "cafemarkt" in current:
        url = photos.get(key(item["code"])) or photos.get(key0(item["code"]))
        if url:
            rel = download_photo(item["code"], url)
            if rel:
                row["images"] = [rel]
                row["image"] = rel
    return {
        "sku": sku,
        "brand": brand,
        "name": name,
        "liste": float(liste),
        "satis": float(satis),
        "fiyat": fiyat,
        "file": item["file"],
    }


def main() -> None:
    kur, tarih = fetch_kur()
    print("kur", kur, tarih)
    raw_price = json.loads(PRICE_PATH.read_text(encoding="utf-8"))
    items = []
    by_key: dict[str, list] = {}
    by_key0: dict[str, list] = {}
    by_compact: dict[str, list] = {}
    for k, v in raw_price.items():
        if k == "_meta" or not isinstance(v, dict):
            continue
        code = v.get("urun_kodu") or k
        page = int(v.get("pdf_page") or 0)
        brand = brand_of(code, page)
        item = {
            "code": code,
            "liste": float(v["liste_fiyati_eur"]),
            "page": page,
            "brand": brand,
            "file": "",
        }
        items.append(item)
        by_key.setdefault(key(code), []).append(item)
        by_key0.setdefault(key0(code), []).append(item)
        by_compact.setdefault(compact(code), []).append(item)
        c0 = compact(code)
        if c0.startswith("22"):
            by_compact.setdefault(c0[2:], []).append(item)
    photos = load_photos()
    used: set[str] = set()
    updated = []
    img_n = 0

    for fp in sorted(DEPT.glob("*.json")):
        if "_items" in fp.name:
            continue
        text = fp.read_text(encoding="utf-8")
        rows = json.loads(text)
        if not isinstance(rows, list):
            continue
        dirty = False
        for row in rows:
            if not in_family(row):
                continue
            hit = None
            for field in ("sku", "model", "marka_urun_kodu", "urun_kodu"):
                if row.get(field):
                    hit = lookup((by_key, by_key0, by_compact), str(row[field]))
                    if hit:
                        break
            if not hit or not hit["brand"]:
                if polish_identity(row):
                    dirty = True
                continue
            before_img = str((row.get("images") or [row.get("image") or ""])[0] or "")
            info = apply_row(row, hit, kur, photos)
            info["file"] = fp.name
            updated.append(info)
            used.add(hit["code"])
            after_img = str((row.get("images") or [""])[0] or "")
            if after_img != before_img and "pimak/web" in after_img:
                img_n += 1
            dirty = True
        if dirty:
            pretty = text.startswith("[\n") or text.startswith("[\r\n")
            body = json.dumps(rows, ensure_ascii=False, indent=2 if pretty else None)
            if not body.endswith("\n"):
                body += "\n"
            fp.write_text(body, encoding="utf-8")
            print("wrote", fp.name)

    if EN_PATH.exists():
        en = json.loads(EN_PATH.read_text(encoding="utf-8"))
        by_id = en.get("byId") or {}
        # second pass: names already on disk; reload is unnecessary, use updated list via dept
        changed_en = 0
        id_name = {}
        for fp in DEPT.glob("*.json"):
            if "_items" in fp.name:
                continue
            rows = json.loads(fp.read_text(encoding="utf-8"))
            if not isinstance(rows, list):
                continue
            for row in rows:
                if row.get("kaynak_fiyat_listesi") == "pimak-27-27-030426" and row.get("id"):
                    id_name[row["id"]] = row["name"]
        for pid, name in id_name.items():
            rec = by_id.get(pid)
            if not isinstance(rec, dict):
                continue
            if rec.get("n") != name:
                rec["n"] = name
                changed_en += 1
        if changed_en:
            EN_PATH.write_text(
                json.dumps(en, ensure_ascii=False, separators=(",", ":")) + "\n",
                encoding="utf-8",
            )
        print("en names", changed_en)

    missing = []
    for item in items:
        if item["code"] in used or not item["brand"]:
            continue
        missing.append(
            {
                "kod": item["code"],
                "marka": item["brand"],
                "sayfa": item["page"],
                "liste_eur": item["liste"],
            }
        )
    meta = raw_price.get("_meta") if isinstance(raw_price.get("_meta"), dict) else {}
    meta["satis_oran"] = 0.55
    meta["iskonto_yuzde"] = 45
    meta["kar_yuzde"] = 0
    meta["not"] = "Satış = liste × %55, üzerine KDV %20. Boğaziçi, Dampak, Gastrolley ayrı marka."
    raw_price["_meta"] = meta
    PRICE_PATH.write_text(json.dumps(raw_price, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    report = {
        "kur": float(kur),
        "tcmb": tarih,
        "guncellenen": len(updated),
        "gorsel": img_n,
        "sitede_yok": len(missing),
        "urunler": missing,
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    from collections import Counter

    print("updated", len(updated), "images", img_n, "missing", len(missing))
    print("updated brands", Counter(u["brand"] for u in updated))
    print("missing brands", Counter(m["marka"] for m in missing))


if __name__ == "__main__":
    main()
