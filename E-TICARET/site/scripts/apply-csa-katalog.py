# -*- coding: utf-8 -*-
"""CSA_KATALOG_2025_GUNCEL.pdf → site fiyatlari.

Katalog (CSA Inox + Karacasan) liste fiyati EUR.
Maliyet = liste × (1 − %58 iskonto) = liste × 0.42
Satis  = maliyet × 1.10 (%10 kar), uzerine KDV %20, TCMB efektif satis kuru.

Kullanim:
  python scripts/apply-csa-katalog.py extract   # PDF -> scripts/data/csa-fiyat.json
  python scripts/apply-csa-katalog.py dry       # eslesme raporu (yazmaz)
  python scripts/apply-csa-katalog.py apply     # dept json + rapor
"""
from __future__ import annotations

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
PDF = Path(r"C:\D Disk\FİYAT LİSTELERİ\CSA_KATALOG_2025_GUNCEL.pdf")
PRICE_PATH = ROOT / "scripts/data/csa-fiyat.json"
REPORT = ROOT / "scripts/data/csa-rapor.json"

ISKONTO = Decimal("0.58")
KAR = Decimal("1.10")
KDV = Decimal("1.20")
MALIYET = Decimal("1") - ISKONTO

UA = "Mozilla/5.0 (compatible; EqustoCatalog/1.0)"
CTX = ssl.create_default_context()

CODE_RE = re.compile(r"^(KRCS|CS)\.[A-Z0-9][A-Z0-9\.\-/]*$")
NUM_RE = re.compile(r"^\d{1,3}(?:\.\d{3})+$|^\d{2,6}$")
DIMS_RE = re.compile(r"^\d{2,4}x\d{2,4}x\d{2,4}$")

# Gorselde okunup dogrulanan (euro isareti sayfada ayri kutuda)
MANUAL = {
    "CS.DBNK.700.T": (3203, 151),
    "CS.DBLK.600.C": (3186, 147),
    "CS.DBL.1200.C": (4278, 147),
}

PRICE_SPEC = re.compile(
    r"^(Kaynak fiyat|Equsto |Liste fiyatı|Cafemarkt|Kur:|Bayi |Satış|Kaynak:|Ürün kodu:|KDV dahil:|Stok:).*$",
    re.I,
)


def num(t: str) -> int:
    return int(t.replace(".", ""))


# ---------------------------------------------------------------- PDF
def extract_pdf() -> dict:
    import fitz

    doc = fitz.open(PDF)
    found: dict[str, list] = defaultdict(list)
    for pno, page in enumerate(doc, start=1):
        words = [
            (w[0], w[1], w[2], w[3], w[4].replace("İ", "I").replace("ı", "I"), *w[5:])
            for w in page.get_text("words")
        ]
        # ".460" gibi kopmus kod parcalarini birlestir
        merged = []
        used = set()
        for i, w in enumerate(words):
            if i in used:
                continue
            t = w[4].strip()
            x0, y0, x1, y1 = w[:4]
            if CODE_RE.match(t):
                for j, v in enumerate(words):
                    if j == i or j in used:
                        continue
                    if abs(v[1] - y0) < 3 and -1 <= v[0] - x1 <= 4 and v[4].startswith("."):
                        t += v[4].strip()
                        x1 = v[2]
                        used.add(j)
                merged.append((x0, y0, t))
        codes = merged
        plain = [w for w in words if NUM_RE.match(w[4].strip())]
        dims = [w for w in words if DIMS_RE.match(w[4].strip())]
        euros = [w for w in words if w[4].strip() == "€"]
        prices = []
        for e in euros:
            cand = [w for w in plain if abs(w[1] - e[1]) < 4 and 0 <= w[0] - e[2] <= 30]
            if not cand:
                continue
            w = min(cand, key=lambda w: w[0])
            nxt = [v for v in plain if abs(v[1] - e[1]) < 4 and 0 < v[0] - w[2] <= 12 and v is not w]
            if nxt:
                continue
            prices.append((w[0], w[1], num(w[4].strip())))
        assigned = defaultdict(list)
        for px, py, val in prices:
            best = None
            for cx, cy, c in codes:
                dy, dx = py - cy, px - cx
                if dy < 10 or dy > 140 or dx < -20 or dx > 140:
                    continue
                if best is None or dy < best[0]:
                    best = (dy, c, cx, cy)
            if best:
                assigned[(best[1], round(best[2]), round(best[3]))].append((best[0], val))
        for cx, cy, c in codes:
            lst = sorted(assigned.get((c, round(cx), round(cy)), []))
            nxt_y = [y for x, y, _ in codes if abs(x - cx) < 8 and y > cy + 5]
            lim = min(nxt_y) if nxt_y else 10**6
            if not lst:
                cands = []
                for d in dims:
                    if abs(d[0] - cx) > 6 or d[1] - cy < 60 or d[1] - cy > 260:
                        continue
                    for w in plain:
                        if abs(w[1] - d[1]) < 4 and 70 <= w[0] - cx <= 110 and w[1] < lim:
                            cands.append((w[1] - cy, num(w[4].strip())))
                if cands:
                    lst = sorted(cands)[:1]
            if not lst and not (137 <= pno <= 143):
                cands = []
                for w in plain:
                    dxx, dyy = w[0] - cx, w[1] - cy
                    if 60 <= dxx <= 115 and 40 <= dyy <= 260 and w[1] < lim and "." not in w[4]:
                        cands.append((dyy, num(w[4].strip())))
                if cands:
                    lst = sorted(cands)[-1:]
            found[c].append({"page": pno, "price": lst[0][1] if lst else None})
    out: dict = {}
    conflicts = {}
    for c, lst in found.items():
        prices = sorted({o["price"] for o in lst if o["price"]})
        page = next((o["page"] for o in lst if o["price"]), lst[0]["page"])
        if c in MANUAL:
            prices = [MANUAL[c][0]]
            page = MANUAL[c][1]
        if not prices:
            out[c] = {"liste_fiyati_eur": None, "pdf_page": page}
        elif len(prices) == 1:
            out[c] = {"liste_fiyati_eur": prices[0], "pdf_page": page}
        else:
            conflicts[c] = prices
            out[c] = {"liste_fiyati_eur": None, "pdf_page": page, "adaylar": prices}
    out["_meta"] = {
        "kaynak": "CSA_KATALOG_2025_GUNCEL.pdf",
        "para_birimi": "EUR",
        "iskonto_yuzde": 58,
        "kar_yuzde": 10,
        "not": "Satış = liste × 0.42 × 1.10, üzerine KDV %20 (TCMB efektif satış)",
        "cakisan_kodlar": conflicts,
    }
    return out


# ---------------------------------------------------------------- eslesme
def split_code(code: str) -> list[str]:
    c = code.upper().strip()
    c = re.sub(r"^(KRCS|CS)\.", "", c)
    toks = [t for t in c.split(".") if t]
    return toks


def canon_site(code: str, name: str) -> tuple[str, str | None]:
    toks = split_code(code)
    fuel = None
    clean = []
    for t in toks:
        if t == "DG":
            fuel = "NG"
            continue
        if t == "LPG":
            fuel = "LPG"
            continue
        if t == "CE":
            continue
        t = re.sub(r"(?<=\d)CE$", "", t)
        clean.append(t)
    if clean and clean[0].endswith("GL") and len(clean[0]) > 3:
        clean[0] = clean[0][:-1]
        fuel = "LPG"
    nm = (name or "").upper()
    if fuel is None:
        if "LPG" in nm.replace(" ", ""):
            fuel = "LPG"
        elif "DOĞALGAZ" in nm or "DOGALGAZ" in nm:
            fuel = "NG"
    return "".join(clean), fuel


def canon_pdf(code: str) -> tuple[str, str]:
    toks = [t for t in split_code(code) if t != "CE"]
    toks = [re.sub(r"(?<=\d)CE$", "", t) for t in toks]
    if toks and toks[0].endswith("GL") and len(toks[0]) > 3:
        toks[0] = toks[0][:-1]
        return "".join(toks), "LPG"
    return "".join(toks), "BASE"


def money(d: Decimal) -> Decimal:
    return d.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def lira(d: Decimal) -> int:
    return int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def fmt_try(n: int) -> str:
    return "₺" + f"{int(n):,}".replace(",", ".") + ",00"


def fetch_kur() -> tuple[Decimal, str]:
    req = urllib.request.Request("https://www.tcmb.gov.tr/kurlar/today.xml", headers={"User-Agent": UA})
    xml = urllib.request.urlopen(req, timeout=30, context=CTX).read().decode("utf-8", "replace")
    tarih = re.search(r'Tarih="([^"]+)"', xml)
    block = re.search(r'Kod="EUR"[^>]*>([\s\S]*?)</Currency>', xml)
    sell = re.search(r"<BanknoteSelling>([\d.]+)</BanknoteSelling>", block.group(1)) if block else None
    if not sell:
        raise SystemExit("TCMB EUR yok")
    return Decimal(sell.group(1)), (tarih.group(1) if tarih else "")


def load_rows():
    rows = []
    for fp in sorted(DEPT.glob("*.json")):
        if "_items" in fp.name:
            continue
        text = fp.read_text(encoding="utf-8")
        data = json.loads(text)
        if not isinstance(data, list):
            continue
        rows.append((fp, text, data))
    return rows


def is_target(row: dict) -> bool:
    b = str(row.get("brand") or "")
    sku = str(row.get("sku") or "")
    return b in ("CSA Inox", "Karacasan") or sku.startswith(("KRCS.", "CS."))


def build_resolver(price: dict):
    idx: dict[str, dict] = defaultdict(dict)
    for code, v in price.items():
        if code == "_meta" or not v.get("liste_fiyati_eur"):
            continue
        key, kind = canon_pdf(code)
        idx[key].setdefault(kind, code)
    return idx


CEK_RE = re.compile(r"^(?P<base>.+?)\.(?P<n>\d+)CEK$")


def resolve(row: dict, price: dict, idx) -> tuple[str | None, str, int | None]:
    sku = str(row.get("sku") or "")
    v = price.get(sku)
    if v and v.get("liste_fiyati_eur"):
        return sku, "kod", None
    key, fuel = canon_site(sku, str(row.get("name") or ""))
    ent = idx.get(key)
    if ent:
        if fuel == "LPG":
            code = ent.get("LPG") or ent.get("BASE")
        else:
            code = ent.get("BASE") or None
        if code:
            return code, "yakin_kod", None
    return None, "yok", None


def main(mode: str) -> None:
    if mode == "extract":
        data = extract_pdf()
        PRICE_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        n = sum(1 for k, v in data.items() if k != "_meta" and v.get("liste_fiyati_eur"))
        print("kod", len(data) - 1, "fiyatli", n)
        print("cakisan", data["_meta"]["cakisan_kodlar"])
        return

    price = json.loads(PRICE_PATH.read_text(encoding="utf-8"))
    idx = build_resolver(price)
    kur, tarih = fetch_kur()
    print("kur", kur, tarih)

    files = load_rows()
    matched, derived, unmatched = [], [], []
    used_codes: set[str] = set()
    pending = []
    for fp, text, data in files:
        for row in data:
            if not is_target(row):
                continue
            code, how, _ = resolve(row, price, idx)
            sku = str(row.get("sku") or "")
            ad = (price.get(sku) or {}).get("adaylar")
            if not code and ad and row.get("cafemarkt_fiyat_kdv_dahil"):
                imp = Decimal(str(row["cafemarkt_fiyat_kdv_dahil"])) / (Decimal("0.5326034") * KDV * kur)
                ii = int(imp.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
                if ii in ad and abs(imp - ii) < Decimal("0.2"):
                    price[sku]["liste_fiyati_eur"] = ii
                    code, how = sku, "kod_cafemarkt_dogrulamali"
            if code:
                liste = price[code]["liste_fiyati_eur"]
                matched.append((fp, row, code, how, liste))
                used_codes.add(code)
                continue
            m = CEK_RE.match(sku)
            if m and m.group("base") in price and price[m.group("base")].get("liste_fiyati_eur"):
                pending.append((fp, row, m))
                continue
            unmatched.append((fp, row))

    # CEK (cekmeceli) varyantlari: kataloglanmis taban + secenek (Cafemarkt fiyatindan dogrulanir)
    K = Decimal("0.5326034") * KDV * kur
    for fp, row, m in pending:
        base_code = m.group("base")
        cm = row.get("cafemarkt_fiyat_kdv_dahil")
        base = price[base_code]["liste_fiyati_eur"]
        if cm:
            implied = Decimal(str(cm)) / K
            ii = int(implied.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            if abs(implied - ii) < Decimal("0.2") and ii > base:
                derived.append((fp, row, base_code, ii, int(m.group("n"))))
                continue
        unmatched.append((fp, row))

    print("eslesen", len(matched), "turetilen(cekmeceli)", len(derived), "katalogda yok", len(unmatched))
    print("eslesme turu", Counter(h for _, _, _, h, _ in matched))
    if mode == "dry":
        Kc = Decimal("0.5326034") * KDV * kur
        for fp, row, code, how, liste in matched:
            cm = row.get("cafemarkt_fiyat_kdv_dahil")
            if cm:
                implied = Decimal(str(cm)) / Kc
                ii = int(implied.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
                if abs(implied - ii) < Decimal("0.2") and ii != liste:
                    print("FARK", row.get("sku"), "->", code, "katalog", liste, "cafemarkt-ima", ii, "|", how)
            elif how == "kod":
                print("CMYOK", row.get("sku"))
        for fp, row, code, how, liste in matched:
            if how != "kod" and False:
                print("YAKIN", row.get("sku"), "->", code, liste, "|", str(row.get("name"))[:55])
        for fp, row, base_code, ii, n in derived[:12]:
            print("TUR", row.get("sku"), "taban", base_code, price[base_code]["liste_fiyati_eur"], "->", ii, "delta", ii - price[base_code]["liste_fiyati_eur"], "cekmece", n)
        for fp, row in unmatched:
            print("YOK", row.get("sku"), "|", str(row.get("name"))[:60])
        return

    # ---- apply
    def apply_row(row: dict, liste: int, code: str, how: str) -> dict:
        liste_d = Decimal(liste)
        satis = money(liste_d * MALIYET * KAR)
        net = lira(satis * kur)
        fiyat = lira(Decimal(net) * KDV)
        row["liste_fiyati_eur"] = float(liste_d)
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
        for drop in (
            "cafemarkt_fiyat_kdv_dahil",
            "cafemarkt_fiyat_equsto_kdv_dahil",
            "cafemarkt_indirim_oran",
            "alis_fiyati_eur",
            "alis_fiyati",
            "odeme_carpani",
            "ekstra_iskonto_oran",
            "fiyat_havale_tl",
            "havale_iskonto_oran",
            "fiyat_tl_override",
            "fiyat_tl_formul",
        ):
            row.pop(drop, None)
        old = str(row.get("specs") or "")
        lines = [ln.strip() for ln in old.splitlines() if ln.strip() and not PRICE_SPEC.match(ln.strip())]
        name = str(row.get("name") or "")
        lines = [ln for ln in lines if ln != name]
        block = [
            name,
            "",
            f"Ürün kodu: {row.get('sku') or ''}",
            f"Liste fiyatı (EUR): {liste}",
            f"Satış: {format(satis, 'f')} EUR + KDV %20",
            f"Kur: 1 EUR = {format(kur, 'f')} TRY",
            f"KDV dahil: {fmt_try(fiyat)}",
            "Kaynak: CSA Katalog 2025",
        ]
        body = "\n".join(lines).strip()
        row["specs"] = "\n".join(block) + (("\n\n" + body) if body else "")
        return {"sku": row.get("sku"), "marka": row.get("brand"), "liste": liste, "satis_eur": float(satis), "fiyat_tl": fiyat, "katalog_kodu": code, "tur": how}

    updated = []
    edits: dict[Path, list] = defaultdict(list)
    for fp, row, code, how, liste in matched:
        updated.append(apply_row(row, int(liste), code, how))
        edits[fp].append(1)
    for fp, row, base_code, ii, n in derived:
        info = apply_row(row, ii, base_code, "cekmeceli_turetilmis")
        info["cekmece"] = n
        updated.append(info)
        edits[fp].append(1)

    for fp, text, data in files:
        if fp not in edits:
            continue
        pretty = text.startswith("[\n") or text.startswith("[\r\n")
        body = json.dumps(data, ensure_ascii=False, indent=2 if pretty else None)
        if not body.endswith("\n"):
            body += "\n"
        fp.write_text(body, encoding="utf-8")
        print("wrote", fp.name, len(edits[fp]))

    # katalogda olup sitede olmayanlar
    site_codes = set()
    for fp, text, data in files:
        for row in data:
            if is_target(row):
                site_codes.add(str(row.get("sku") or ""))
    eksik = []
    for code, v in price.items():
        if code == "_meta":
            continue
        if code in used_codes or code in site_codes:
            continue
        eksik.append(
            {
                "kod": code,
                "marka": "CSA Inox" if code.startswith("CS.") else "Karacasan",
                "sayfa": v.get("pdf_page"),
                "liste_eur": v.get("liste_fiyati_eur"),
            }
        )
    report = {
        "kur": float(kur),
        "tcmb": tarih,
        "formul": "liste × 0.42 × 1.10 × kur × 1.20",
        "guncellenen": len(updated),
        "turetilen_cekmeceli": len(derived),
        "katalogda_olmayan_site_urunleri": [
            {"sku": r.get("sku"), "ad": r.get("name"), "marka": r.get("brand")} for _, r in unmatched
        ],
        "sitede_olmayan_katalog_kodlari": eksik,
        "guncellenen_urunler": updated,
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("updated", len(updated), "katalogda olmayan", len(unmatched), "sitede yok", len(eksik))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "dry")
