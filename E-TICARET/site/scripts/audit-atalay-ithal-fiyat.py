"""Atalay İthal fiyat kontrolü (sadece rapor, yazmaz).

Kaynak PDF: ATALAY İTHAL 2023-1.pdf (tüm sayfalar, EURO fiyatlı satırlar).
Hedef satış: liste × 0.50 (%55 iskonto + %10 kâr ≈ %50) × TCMB EUR × 1.20 KDV.

Çıktı: scripts/data/atalay-ithal-fiyat-audit.json
"""
from __future__ import annotations

import importlib.util
import json
import re
from collections import Counter, defaultdict
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parent.parent
PDF = Path(r"C:\D Disk\FİYAT LİSTELERİ\ATALAY  İTHAL 2023-1.pdf")
OUT = ROOT / "scripts" / "data" / "atalay-ithal-fiyat-audit.json"
SAYL_JSON = ROOT / "scripts" / "data" / "atalay-ithal-2023-sayl.json"

CODE = re.compile(r"^[A-Z0-9][A-Z0-9.\-/]{1,40}$", re.I)
PRICE = re.compile(r"^([\d\.]+)\s*EURO$", re.I)
SKIP_CODES = {
    "MODEL", "FIYAT", "FIYAT ", "EURO", "GN", "AISI", "RGB", "LED", "XL",
    "BLACK", "CHROME", "KAPASITE", "ERISIM", "ISI", "VOLTAJ",
}

spec = importlib.util.spec_from_file_location(
    "apply_csa", ROOT / "scripts" / "apply-csa-katalog.py"
)
apply_csa = importlib.util.module_from_spec(spec)
assert spec.loader
spec.loader.exec_module(apply_csa)
fetch_kur = apply_csa.fetch_kur


def nk(s: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(s).upper().replace("İ", "I"))


def parse_euro(raw: str) -> float:
    raw = raw.strip()
    if "," in raw:
        return float(raw.replace(".", "").replace(",", "."))
    parts = raw.split(".")
    if len(parts) == 2 and len(parts[1]) == 3:
        return float(parts[0] + parts[1])
    return float(raw)


def money(d: Decimal) -> Decimal:
    return d.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def lira(d: Decimal) -> int:
    return int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def expected_tl(liste: float, kur: Decimal) -> tuple[float, int, int]:
    sat = money(Decimal(str(liste)) * Decimal("0.50"))
    net = lira(sat * kur)
    tl = lira(Decimal(net) * Decimal("1.20"))
    return float(sat), net, tl


def parse_pdf() -> list[dict]:
    """Sayfa 71-88 için Sayl JSON; tüm PDF için satır-tabanlı EURO eşlemesi."""
    items: dict[str, dict] = {}
    if SAYL_JSON.exists():
        for u in json.loads(SAYL_JSON.read_text(encoding="utf-8"))["urunler"]:
            items[nk(u["kod"])] = {
                "kod": u["kod"],
                "eur": u["eur"],
                "sayfa": u["sayfa"],
                "kaynak": "sayl-parse",
            }

    doc = fitz.open(str(PDF))
    for pi in range(doc.page_count):
        lines = [ln.strip() for ln in doc[pi].get_text().splitlines() if ln.strip()]
        in_table = False
        cur: str | None = None
        for ln in lines:
            if ln == "Fiyat" or ln.startswith("Fiyat"):
                in_table = True
                cur = None
                continue
            if not in_table:
                continue
            m = PRICE.match(ln)
            if m and cur:
                eur = parse_euro(m.group(1))
                key = nk(cur)
                if key and key not in items:
                    items[key] = {
                        "kod": cur,
                        "eur": eur,
                        "sayfa": pi + 1,
                        "kaynak": "full-parse",
                    }
                cur = None
                continue
            if CODE.match(ln) and not PRICE.match(ln):
                up = ln.upper()
                if up in SKIP_CODES or up.startswith("FIYAT"):
                    continue
                # skip pure numbers like page numbers
                if re.fullmatch(r"\d{1,3}", ln):
                    continue
                cur = ln
    return list(items.values())


def site_atalay_ithal() -> list[dict]:
    out = []
    for f in (ROOT / "public" / "data" / "dept").glob("*.json"):
        for r in json.loads(f.read_text(encoding="utf-8")):
            src = str(r.get("kaynak_fiyat_listesi") or "")
            if "atalay" in src.lower() and "ithal" in src.lower():
                out.append({**r, "_dept_file": f.name})
            elif str(r.get("brand") or "") == "Sayl":
                out.append({**r, "_dept_file": f.name})
    return out


def match_pdf(sku: str, pdf: dict[str, dict]) -> dict | None:
    k = nk(sku)
    if k in pdf:
        return pdf[k]
    # VS8N → V8N
    if k.startswith("VS") and len(k) > 2:
        rest = k[2:]
        if rest and not rest.startswith(("X", "M", "TL", "S")):
            alt = "V" + rest
            if alt in pdf:
                return pdf[alt]
    # strip leading brand numeric prefixes like 058.NO.11 → try NO11 / NO.11
    for cand in (
        re.sub(r"^\d+\.", "", sku),
        re.sub(r"^\d+", "", sku),
    ):
        kk = nk(cand)
        if kk in pdf:
            return pdf[kk]
    return None


def main() -> None:
    kur, kur_tarih = fetch_kur()
    pdf_list = parse_pdf()
    pdf = {nk(x["kod"]): x for x in pdf_list}
    site = site_atalay_ithal()

    rows_out = []
    ok = low = high = no_liste = no_pdf = 0
    by_src = Counter()
    by_brand = Counter()
    ratio_cnt = Counter()

    for r in site:
        src = str(r.get("kaynak_fiyat_listesi") or "")
        by_src[src] += 1
        by_brand[str(r.get("brand") or "")] += 1
        liste = r.get("liste_fiyati_eur")
        sat = r.get("satis_fiyati_eur") or r.get("satis_eur_indirimli")
        hit = match_pdf(str(r.get("sku") or ""), pdf)
        # also try model / marka_urun_kodu
        if not hit:
            for field in ("model", "marka_urun_kodu", "pdf_kod"):
                if r.get(field):
                    hit = match_pdf(str(r[field]), pdf)
                    if hit:
                        break

        exp_sat = exp_net = exp_tl = None
        pdf_eur = hit["eur"] if hit else None
        use_liste = float(liste) if liste else (float(pdf_eur) if pdf_eur else None)
        if use_liste:
            exp_sat, exp_net, exp_tl = expected_tl(use_liste, kur)

        site_tl = r.get("fiyat_tl")
        status = "ok"
        if use_liste is None:
            status = "liste_yok"
            no_liste += 1
        elif site_tl is None:
            status = "fiyat_yok"
        else:
            diff = int(site_tl) - int(exp_tl)
            if abs(diff) <= 2:
                status = "ok_050"
                ok += 1
            elif int(site_tl) < int(exp_tl) - 2:
                status = "dusuk"  # site cheaper than %50 (e.g. still 0.45)
                low += 1
            else:
                status = "yuksek"
                high += 1

        if sat and liste:
            ratio_cnt[round(float(sat) / float(liste), 2)] += 1

        if not hit:
            no_pdf += 1

        rows_out.append(
            {
                "sku": r.get("sku"),
                "brand": r.get("brand"),
                "name": r.get("name"),
                "kaynak": src,
                "liste_eur": liste,
                "satis_eur": sat,
                "iskonto_oran": r.get("iskonto_oran"),
                "satis_oran": r.get("satis_oran"),
                "fiyat_tl": site_tl,
                "pdf_kod": hit["kod"] if hit else None,
                "pdf_eur": pdf_eur,
                "pdf_sayfa": hit["sayfa"] if hit else None,
                "hedef_satis_eur": exp_sat,
                "hedef_tl_kdv": exp_tl,
                "fark_tl": (int(site_tl) - int(exp_tl)) if (site_tl is not None and exp_tl is not None) else None,
                "status": status,
            }
        )

    # PDF'te olup site atalay-ithal kümesinde eşleşmeyen
    matched_pdf = {nk(x["pdf_kod"]) for x in rows_out if x.get("pdf_kod")}
    pdf_only = [
        {"kod": u["kod"], "eur": u["eur"], "sayfa": u["sayfa"]}
        for k, u in pdf.items()
        if k not in matched_pdf
    ]

    # Sayl 0.45 özel özet
    sayl = [x for x in rows_out if x["brand"] == "Sayl"]
    sayl_045 = sum(
        1
        for x in sayl
        if x.get("liste_eur") and x.get("satis_eur") and abs(float(x["satis_eur"]) / float(x["liste_eur"]) - 0.45) < 0.01
    )

    report = {
        "pdf": str(PDF),
        "kur": float(kur),
        "kur_tarih": kur_tarih,
        "hedef_formul": "liste × 0.50 (%55 iskonto × 1.10 kâr) × kur × 1.20 KDV",
        "pdf_urun_sayisi": len(pdf_list),
        "site_atalay_ithal_sayisi": len(site),
        "ozet": {
            "hedefe_uygun_050": ok,
            "sitede_dusuk_045_veya_alt": low,
            "sitede_yuksek": high,
            "liste_yok": no_liste,
            "pdf_eslesmedi": no_pdf,
            "pdf_sitede_yok_veya_eslesmedi": len(pdf_only),
        },
        "satis_liste_oran_dagilimi": dict(ratio_cnt.most_common()),
        "kaynak_dagilimi": dict(by_src),
        "marka_dagilimi": dict(by_brand),
        "sayl": {
            "adet": len(sayl),
            "hala_045": sayl_045,
            "hedefe_gore_dusuk": sum(1 for x in sayl if x["status"] == "dusuk"),
        },
        "dusuk_ornekler": [x for x in rows_out if x["status"] == "dusuk"][:40],
        "yuksek_ornekler": [x for x in rows_out if x["status"] == "yuksek"][:20],
        "pdf_eslesmeyen_site": [x for x in rows_out if not x.get("pdf_kod")][:30],
        "satirlar": rows_out,
        "pdf_sitede_yok_ornek": pdf_only[:60],
    }
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("PDF urun", len(pdf_list), "site atalay-ithal", len(site))
    print("hedef formul: liste x 0.50 x kur x 1.20")
    print("kur", kur, kur_tarih)
    print("ozet", report["ozet"])
    print("oran dagilimi", report["satis_liste_oran_dagilimi"])
    print("kaynak", report["kaynak_dagilimi"])
    print("marka", report["marka_dagilimi"])
    print("sayl", report["sayl"])
    print("dusuk ornek:")
    for x in report["dusuk_ornekler"][:15]:
        print(
            " ",
            x["brand"],
            x["sku"],
            "liste",
            x["liste_eur"],
            "site",
            x["fiyat_tl"],
            "hedef",
            x["hedef_tl_kdv"],
            "fark",
            x["fark_tl"],
        )


if __name__ == "__main__":
    main()
