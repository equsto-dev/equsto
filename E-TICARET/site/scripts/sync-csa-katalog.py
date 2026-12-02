# -*- coding: utf-8 -*-
"""CSA Inox (KRCS / CS kodlari): katalog tek kaynak.

1. Katalogda olmayan (Cafemarkt kaynakli) satirlar silinir.
2. Ayni katalog koduna giden tekrar satirlar tek satira iner.
3. Katalog + csainox.com.tr kaydi olan urunlerin gorsel ve teknik bilgisi resmi siteden gelir.
4. Katalogda ve resmi sitede olup sitede olmayan urunler eklenir.
Fiyat: liste x 0.42 x 1.10 x TCMB efektif satis x 1.20 (apply-csa-katalog.py ile ayni).

Kullanim: python scripts/sync-csa-katalog.py dry|apply
"""
from __future__ import annotations

import hashlib
import importlib.util
import io
import json
import re
import ssl
import sys
import urllib.request
from collections import Counter, defaultdict
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEPT = ROOT / "public/data/dept"
PRICE_PATH = ROOT / "scripts/data/csa-fiyat.json"
WEB_PATH = ROOT / "scripts/data/csa-web-products.json"
REPORT = ROOT / "scripts/data/csa-sync-rapor.json"
KART_PATH = ROOT / "scripts/data/csa-pdf-kart.json"
PDF_IMG_SRC = ROOT / "public/images/catalog/csa/pdf"
EN_PATH = ROOT / "public/data/i18n/products-en-by-id.json"
IMG_DIR = ROOT / "public/images/catalog/csa/web"
API = "https://admin.csainox.com.tr"
UA = "Mozilla/5.0 (compatible; EqustoCatalog/1.0)"
CTX = ssl.create_default_context()

ISKONTO_MALIYET = Decimal("0.42")
KAR = Decimal("1.10")
KDV = Decimal("1.20")

spec = importlib.util.spec_from_file_location("apply_csa", ROOT / "scripts/apply-csa-katalog.py")
apply_csa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(apply_csa)  # type: ignore

fetch_kur = apply_csa.fetch_kur
fmt_try = apply_csa.fmt_try
canon_site = apply_csa.canon_site
canon_pdf = apply_csa.canon_pdf


def n(code: str) -> str:
    return re.sub(r"\s+", "", str(code or "").upper().replace("İ", "I"))


def money(d: Decimal) -> Decimal:
    return d.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def lira(d: Decimal) -> int:
    return int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def http(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    return urllib.request.urlopen(req, timeout=60, context=CTX).read()


def load_web(refresh: bool = False) -> list[dict]:
    if WEB_PATH.exists() and not refresh:
        return json.loads(WEB_PATH.read_text(encoding="utf-8"))
    items: list[dict] = []
    page = 1
    while True:
        d = json.loads(
            http(f"{API}/api/products?pagination[page]={page}&pagination[pageSize]=100&populate=*").decode("utf-8")
        )
        items += d["data"]
        if page >= d["meta"]["pagination"]["pageCount"]:
            break
        page += 1
    WEB_PATH.write_text(json.dumps(items, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return items


def web_index(items: list[dict]) -> dict[str, tuple[dict, dict]]:
    idx: dict[str, tuple[dict, dict]] = {}
    for it in items:
        for v in it.get("ProductVariant") or []:
            idx.setdefault(n(v["ModelCode"]), (it, v))
    return idx


_img_cache: dict[int, list[str]] = {}


def product_images(it: dict, limit: int = 3) -> list[str]:
    """Resmi siteden resimleri indir, JPEG olarak kaydet. Goreli yol listesi doner."""
    pid = int(it["id"])
    if pid in _img_cache:
        return _img_cache[pid]
    from PIL import Image

    out: list[str] = []
    for i, im in enumerate(it.get("Images") or []):
        if len(out) >= limit:
            break
        fm = im.get("formats") or {}
        url = (fm.get("large") or fm.get("medium") or im).get("url") if isinstance(fm, dict) else None
        if not url:
            url = im.get("url")
        if not url:
            continue
        name = f"csa-{it['Slug']}-{len(out) + 1}.jpg"
        dest = IMG_DIR / name
        if not dest.exists() or dest.stat().st_size < 2000:
            try:
                raw = http(url if url.startswith("http") else API + url)
                img = Image.open(io.BytesIO(raw))
                if img.mode in ("RGBA", "LA", "P"):
                    img = img.convert("RGBA")
                    bg = Image.new("RGB", img.size, (255, 255, 255))
                    bg.paste(img, mask=img.split()[-1])
                    img = bg
                else:
                    img = img.convert("RGB")
                img.thumbnail((1000, 1000))
                IMG_DIR.mkdir(parents=True, exist_ok=True)
                img.save(dest, "JPEG", quality=84, optimize=True)
            except Exception as e:  # noqa: BLE001
                print("IMG FAIL", it["Slug"], url, e)
                continue
        out.append(f"images/catalog/csa/web/{name}")
    _img_cache[pid] = out
    return out


def parse_dims(s: str) -> tuple[int, int, int] | None:
    m = re.match(r"^\s*(\d{2,4})\s*x\s*(\d{2,4})\s*x\s*(\d{2,4})", str(s or ""), re.I)
    if not m:
        return None
    a, b, c = (int(m.group(i)) for i in (1, 2, 3))
    if a == 0 and b >= 1000:  # resmi sitede "000 x 1547 x 1967" yazim hatasi (1000)
        a = 1000
    if min(a, b, c) < 100 and "." in s:
        return None
    return a, b, c


def energy_label(code: str, it: dict, v: dict) -> str:
    key, kind = canon_pdf(code)
    en = str(v.get("EnergyType") or "").upper()
    name = it["Name"]
    gas = "Gazlı" in name or "Gaz" in name or en in ("NG", "LPG")
    if not gas:
        return ""
    if kind == "LPG" or en == "LPG":
        return "LPG"
    return "Doğalgazlı"


def series_of(it: dict) -> str:
    for c in it.get("categories") or []:
        if c.get("IsMainCategory") and re.match(r"^\d{3} Serisi$", c["Name"]):
            return c["Name"]
    return ""


def cs_label(code: str) -> str:
    toks = code.split(".")
    if len(toks) < 2:
        return code
    return "CS-" + toks[1] + (" " + "-".join(toks[2:]) if len(toks) > 2 else "")


def build_name(code: str, it: dict, v: dict) -> str:
    base = re.sub(r"\s+", " ", it["Name"]).strip()
    dims = parse_dims(v.get("NetDimensions"))
    if code.startswith("CS."):
        return f"CSA {cs_label(code)} {base}".strip()
    ser = series_of(it)
    parts = [(ser + " " if ser and not base.startswith(ser) else "") + base]
    if dims and "mm" not in base:
        parts.append(f"{dims[0]}x{dims[1]}x{dims[2]} mm")
    fuel = energy_label(code, it, v)
    if fuel and fuel.lower() not in base.lower():
        parts.append(fuel)
    return ", ".join(parts)


def teknik(code: str, it: dict, v: dict) -> list[str]:
    out = [f"Ürün kodu: {code}"]
    dims = parse_dims(v.get("NetDimensions"))
    if dims:
        out.append(f"Ölçü: {dims[0]}x{dims[1]}x{dims[2]} mm")
    g = parse_dims(v.get("GrossDimensions"))
    if g:
        out.append(f"Paketli ölçü: {g[0]}x{g[1]}x{g[2]} mm")
    if v.get("Weight"):
        out.append(f"Ağırlık: {v['Weight']}")
    if v.get("InnerVolume"):
        out.append(f"Kapasite: {v['InnerVolume']}")
    if v.get("PowerConsumption"):
        out.append(f"Güç: {v['PowerConsumption']}")
    if v.get("TemperatureRange"):
        out.append(f"Sıcaklık: {v['TemperatureRange']}")
    if v.get("EnergyClass"):
        out.append(f"Enerji sınıfı: {v['EnergyClass']}")
    if v.get("HasCECertificate"):
        out.append(f"CE belge: {v['HasCECertificate']}")
    return out


def description(it: dict) -> str:
    parts = []
    if it.get("Description"):
        parts.append(str(it["Description"]).strip())
    if it.get("features"):
        parts.append("\n".join(x.strip() for x in str(it["features"]).splitlines() if x.strip()))
    return "\n".join(p for p in parts if p)


def price_fields(row: dict, liste: int, kur: Decimal) -> int:
    satis = money(Decimal(liste) * ISKONTO_MALIYET * KAR)
    net = lira(satis * kur)
    fiyat = lira(Decimal(net) * KDV)
    row["liste_fiyati_eur"] = float(liste)
    row["satis_fiyati_eur"] = float(satis)
    row["satis_eur_indirimli"] = float(satis)
    row["iskonto_oran"] = 58
    row["equsto_kar_oran"] = 10
    row["kur_eur_try"] = float(kur)
    row["kdv_oran"] = 20
    row["fiyat_tl_net"] = net
    row["fiyat_tl"] = fiyat
    row["price"] = f"{fmt_try(fiyat)} KDV dahil"
    row["para_birimi"] = "EUR"
    row["fiyat_kaynak"] = "csa-katalog-2025"
    row["kaynak_fiyat_listesi"] = "csa-katalog-2025"
    row["fiyat_bekleniyor"] = False
    return fiyat


def specs_text(row: dict, liste: int = 0, kur: Decimal | None = None) -> str:
    """Musteriye gorunen metin. Liste fiyati, iskonto, kur gibi dahili bilgi YAZILMAZ."""
    lines = [row["name"], "", f"Ürün kodu: {row.get('sku')}"]
    body = [x for x in (row.get("teknik_ozellikler") or []) if not str(x).startswith("Ürün kodu")]
    if row.get("description"):
        lines += ["", str(row["description"])]
    if body:
        lines += ["", *body]
    return "\n".join(lines)


def is_csa_row(r: dict) -> bool:
    sku = str(r.get("sku") or "")
    return str(r.get("brand") or "") in ("CSA Inox", "Karacasan") or sku.startswith(("KRCS.", "CS."))


def brand_of(sku: str) -> tuple[str, str, str]:
    """KRCS.* (pisirme/hazirlik) = Karacasan, CS.* (sogutma) = CSA Inox."""
    if str(sku).startswith("KRCS."):
        return "Karacasan", "KARACASAN", "karacasan"
    return "CSA Inox", "CSAINOX", "csa-inox"


def short_brand(sku: str) -> str:
    return "Karacasan" if str(sku).startswith("KRCS.") else "CSA"


def clean_identity(row: dict) -> None:
    sku = str(row.get("sku") or "")
    brand, kod, idp = brand_of(sku)
    row["brand"] = brand
    row["oem_brand"] = brand
    row["marka_kodu"] = kod
    row["equsto_kod"] = f"EQ-{kod}.{sku}"
    rid = str(row.get("id") or "")
    if "__" in rid:
        tail = rid.split("__", 1)[1]
        row["id"] = f"{idp}__{tail}"
    nm = re.sub(r"^(CSA|Karacasan)\s+", "", str(row.get("name") or "")).strip()
    nm = f"{short_brand(sku)} {nm}"
    row["name"] = nm
    for drop in ("cafemarkt_id", "cafemarkt_url", "cafemarkt_fiyat_kdv_dahil", "cafemarkt_fiyat_equsto_kdv_dahil"):
        row.pop(drop, None)
    row["keywords"] = [x for x in dict.fromkeys([brand, sku, nm]) if x]
    t = row.get("teknik_ozellikler")
    if isinstance(t, list):
        row["teknik_ozellikler"] = [x for x in t if not str(x).startswith("Stok:")]


def upper_tr(ch: str) -> str:
    return {"i": "İ", "ı": "I"}.get(ch, ch.upper())


def lower_tr(w: str) -> str:
    return w.replace("İ", "i").replace("I", "ı").lower()


def tr_title(s: str) -> str:
    words = [w for w in re.split(r"\s+", str(s or "").strip()) if w]
    out = []
    for w in words:
        lw = lower_tr(w)
        out.append(upper_tr(lw[:1]) + lw[1:])
    return " ".join(out)


TITLE_FIX = {"KRCS.UKMS": "ET KIYMA MAKİNASI SOĞUTMALI"}


def dims_unit(code: str, olcu: str) -> str:
    try:
        mx = max(int(x) for x in str(olcu).split("x"))
    except ValueError:
        return "mm"
    return "cm" if code.startswith("CS.") or mx < 100 else "mm"


def pdf_name(code: str, kart: dict) -> str:
    key, kind = canon_pdf(code)
    baslik = kart.get("baslik") or ""
    for pre, t in TITLE_FIX.items():
        if code.startswith(pre):
            baslik = t
    if code.startswith("CS."):
        if re.search(r"VERTICAL|REFRIGERATOR", baslik.upper()):
            baslik = "DİKEY BUZDOLABI"
        if ".DBL" in code and "BUZDOLAB" in baslik.upper().replace("İ", "I"):
            baslik = re.sub(r"(?i)buzdolab[ıi]", "DERİN DONDURUCU", baslik)
    title = tr_title(baslik) if baslik else ""
    seri = tr_title(kart.get("seri") or "")
    parts = []
    head = f"{seri} {title}".strip() if seri and seri.split()[0] not in title else title
    if head:
        parts.append(head)
    olcu = kart.get("olcu")
    if code.startswith("CS."):
        parts = [f"{cs_label(code)} {parts[0]}".strip()] if parts else [cs_label(code)]
    if olcu:
        parts.append(f"{olcu} {dims_unit(code, olcu)}")
    alpha = re.sub(r"[^A-Z]", "", (code.split(".") + ["", ""])[1])
    elek = "elektrikli" in lower_tr(title)
    if kind == "LPG":
        parts.append("LPG")
    elif code.startswith("KRCS.") and not elek and ("gazlı" in lower_tr(title) or alpha.endswith("G")):
        parts.append("Doğalgazlı")
    return ", ".join(parts) if parts else code


def pdf_dept(code: str, kart: dict) -> str:
    if code.startswith("CS."):
        return "sogutma"
    t = lower_tr(kart.get("baslik") or "") + " " + lower_tr(code)
    if any(k in t for k in ("kıyma", "hamur yoğur", "patates soy", "ukms", "kafesli")):
        return "hazirlik"
    if "bulaşık" in t:
        return "yikama"
    return "pisirme"


def main(mode: str) -> None:
    price = json.loads(PRICE_PATH.read_text(encoding="utf-8"))
    rep = json.loads((ROOT / "scripts/data/csa-rapor.json").read_text(encoding="utf-8"))
    updated = {u["sku"]: u for u in rep["guncellenen_urunler"]}
    unmatched_skus = {u["sku"] for u in rep["katalogda_olmayan_site_urunleri"]}
    web = web_index(load_web(refresh=(mode == "refresh")))
    kur, tarih = fetch_kur()
    print("kur", kur, tarih)

    files: list[tuple[Path, str, list]] = []
    for fp in sorted(DEPT.glob("*.json")):
        if "_items" in fp.name:
            continue
        text = fp.read_text(encoding="utf-8")
        data = json.loads(text)
        if isinstance(data, list):
            files.append((fp, text, data))

    removed: list[dict] = []
    dup_removed: list[dict] = []
    img_web = 0
    img_cafemarkt: list[str] = []
    present: set[str] = set()
    seen_code: dict[str, tuple[Path, dict]] = {}
    kept_total = 0

    for fp, text, data in files:
        keep = []
        for r in data:
            if not is_csa_row(r):
                keep.append(r)
                continue
            sku = str(r.get("sku") or "")
            u = updated.get(sku)
            imgs0 = r.get("images") or []
            if not u and (not imgs0 or all("/csa/pdf/" in i for i in imgs0)):
                continue  # onceki senkronda PDF/gorselsiz eklenen satir: yeniden uretilir
            if not u and sku not in unmatched_skus and (price.get(sku) or {}).get("liste_fiyati_eur"):
                u = {"katalog_kodu": sku, "tur": "kod"}  # onceki senkronda eklenen katalog satiri
            if sku in unmatched_skus or not u:
                removed.append({"sku": sku, "ad": r.get("name"), "neden": "katalogda yok"})
                continue
            kod = u["katalog_kodu"]
            tur = u.get("tur")
            # tekrar: ayni katalog koduna giden ikinci satir
            if tur != "cekmeceli_turetilmis":
                prev = seen_code.get(kod)
                if prev:
                    prev_fp, prev_row = prev
                    # tercih: sku == katalog kodu olan satir
                    if sku == kod and str(prev_row.get("sku")) != kod:
                        dup_removed.append({"sku": str(prev_row.get("sku")), "ad": prev_row.get("name"), "kod": kod})
                        prev_row["__drop"] = True
                    else:
                        dup_removed.append({"sku": sku, "ad": r.get("name"), "kod": kod})
                        continue
                seen_code[kod] = (fp, r)
            r["__kod"] = kod
            r["__tur"] = tur
            keep.append(r)
        data[:] = keep
    for fp, text, data in files:
        data[:] = [r for r in data if not r.get("__drop")]

    for fp, text, data in files:
        for r in data:
            if not is_csa_row(r) or "__kod" not in r:
                continue
            kod = r.pop("__kod")
            tur = r.pop("__tur", None)
            sku = str(r.get("sku") or "")
            present.add(kod)
            clean_identity(r)
            kept_total += 1
            hit = web.get(n(sku)) or (web.get(n(kod)) if tur != "cekmeceli_turetilmis" else None)
            if hit:
                it, v = hit
                imgs = product_images(it) if mode in ("apply", "refresh") else (it.get("Images") and ["x"])
                if imgs:
                    if mode in ("apply", "refresh"):
                        r["images"] = imgs
                        r["image"] = imgs[0]
                    img_web += 1
                    r["teknik_ozellikler"] = teknik(sku, it, v)
                    desc = description(it)
                    if desc:
                        r["description"] = desc
                        r["aciklama"] = desc
                    if mode in ("apply", "refresh"):
                        r["specs"] = specs_text(r, int(r["liste_fiyati_eur"]), kur)
                    continue
            img_cafemarkt.append(sku)
            if mode in ("apply", "refresh"):
                r["specs"] = specs_text(r, int(r["liste_fiyati_eur"]), kur) if not r.get("description") else specs_text(r, int(r["liste_fiyati_eur"]), kur)

    # ---- yeni urunler: katalog (PDF) tek kaynak; gorsel/metin resmi siteden, yoksa PDF kartindan
    kart = json.loads(KART_PATH.read_text(encoding="utf-8")) if KART_PATH.exists() else {}
    by_dept = {fp.stem: data for fp, text, data in files}
    added: list[dict] = []
    added_noimg: list[dict] = []
    added_pdf: list[dict] = []
    for code, pv in sorted(price.items()):
        if code == "_meta" or not pv.get("liste_fiyati_eur"):
            continue
        if code in present:
            continue
        hit = web.get(n(code))
        kc = kart.get(code) or {}
        brand, brand_kod, idp = brand_of(code)
        sl = re.sub(r"[^a-z0-9]+", "-", code.lower()).strip("-")
        if hit:
            it, v = hit
            imgs = product_images(it) if mode in ("apply", "refresh") else (["x"] if it.get("Images") else [])
            dept = "sogutma" if code.startswith("CS.") else "pisirme"
            name = build_name(code, it, v)
            tek = teknik(code, it, v)
            desc = description(it)
            dims = parse_dims(v.get("NetDimensions"))
            kaynak = "resmi-site"
        elif kc:
            dept = pdf_dept(code, kc)
            name = pdf_name(code, kc)
            tek = [f"Ürün kodu: {code}"]
            if kc.get("olcu"):
                tek.append(f"Ölçü: {kc['olcu']} {dims_unit(code, kc['olcu'])}")
            desc = "\n".join(kc.get("ozellik") or [])
            d3 = re.match(r"^(\d+)x(\d+)x(\d+)$", str(kc.get("olcu") or ""))
            dims = tuple(int(x) for x in d3.groups()) if d3 and dims_unit(code, kc["olcu"]) == "mm" else None
            imgs = []
            rs = kc.get("resim") or {}
            if rs.get("dosya") and (PDF_IMG_SRC / rs["dosya"]).exists():
                imgs = [f"images/catalog/csa/pdf/{rs['dosya']}"]
            kaynak = "katalog-pdf"
        else:
            continue
        dept_label = {"sogutma": "Soğutma", "pisirme": "Pişirme", "hazirlik": "Hazırlık", "yikama": "Yıkama"}[dept]
        name = f"{short_brand(code)} {re.sub(r'^(CSA|Karacasan)\s+', '', name)}".strip()
        row = {
            "category": dept,
            "brand": brand,
            "name": name,
            "images": imgs,
            "sku": code,
            "model": code,
            "oem_brand": brand,
            "dept": dept,
            "id": f"{idp}__{sl}",
            "equsto_kod": f"EQ-{brand_kod}.{code}",
            "marka_kodu": brand_kod,
            "marka_urun_kodu": code,
            "urun_kategori": dept_label,
            "urun_alt_kategori": dept_label,
            "alt_kategori_1": dept,
            "alt_kategori_2": dept_label,
            "kategori_yolu": [dept_label, dept],
            "teknik_ozellikler": tek,
            "keywords": [brand, code, name],
        }
        if imgs:
            row["image"] = imgs[0]
        if desc:
            row["description"] = desc
            row["aciklama"] = desc
        if dims:
            row["olculer"] = {"genislik_mm": dims[0], "derinlik_mm": dims[1], "yukseklik_mm": dims[2]}
            row["olcu_etiket"] = f"{dims[0]}×{dims[1]}×{dims[2]} mm"
        price_fields(row, int(pv["liste_fiyati_eur"]), kur)
        row["specs"] = specs_text(row)
        by_dept[dept].append(row)
        rec = {"sku": code, "ad": name, "dept": dept, "liste": pv["liste_fiyati_eur"], "kaynak": kaynak, "gorsel": len(imgs)}
        added.append(rec)
        if not imgs:
            added_noimg.append(rec)
        if kaynak == "katalog-pdf":
            added_pdf.append(rec)
    skipped_noimg = [a["sku"] for a in added_noimg]
    pdf_only: list[dict] = []

    print("silinen (katalogda yok)", len(removed), "tekrar silinen", len(dup_removed))
    print("kalan CSA satiri", kept_total, "resmi gorselli", img_web, "Cafemarkt gorselli kalan", len(img_cafemarkt))
    print("yeni eklenen", len(added), "(PDF kartindan", len(added_pdf), ") gorselsiz", len(added_noimg))

    if mode == "dry":
        return

    for fp, text, data in files:
        pretty = text.startswith("[\n") or text.startswith("[\r\n")
        body = json.dumps(data, ensure_ascii=False, indent=2 if pretty else None, separators=None if pretty else (",", ":"))
        if not body.endswith("\n"):
            body += "\n"
        if body != text:
            fp.write_text(body, encoding="utf-8", newline="\n")
            print("wrote", fp.name)

    # EN adlari
    if EN_PATH.exists():
        en = json.loads(EN_PATH.read_text(encoding="utf-8"))
        by_id = en.get("byId") or {}
        ch = 0
        for fp, text, data in files:
            for r in data:
                if r.get("kaynak_fiyat_listesi") == "csa-katalog-2025" and r.get("id") in by_id:
                    rec = by_id[r["id"]]
                    if isinstance(rec, dict) and rec.get("n"):
                        want = short_brand(str(r.get("sku") or ""))
                        new_n = re.sub(r"^(CSA|Karacasan)\b", want, rec["n"])
                        if new_n != rec["n"]:
                            rec["n"] = new_n
                            ch += 1
        if ch:
            EN_PATH.write_text(json.dumps(en, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
        print("en", ch)

    REPORT.write_text(
        json.dumps(
            {
                "kur": float(kur),
                "silinen_katalogda_yok": removed,
                "tekrar_silinen": dup_removed,
                "eklenen": added,
                "gorselsiz_eklenen": added_noimg,
                "pdf_kartindan_eklenen": added_pdf,
                "cafemarkt_gorseli_kalan": img_cafemarkt,
                
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "dry")
