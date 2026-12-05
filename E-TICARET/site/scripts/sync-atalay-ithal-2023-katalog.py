"""ATALAY İTHAL 2023-1.pdf = asıl kaynak.

- Katalogda olan site ürünleri: liste × 0.50 × kur × 1.20 KDV
- Katalogda olmayan Atalay-ithal / Sayl satırları: kaldır + rapor
- Katalogda olup sitede olmayan: rapora yaz

Kullanim:
  python scripts/parse-atalay-ithal-sayl.py
  python scripts/parse-atalay-ithal-2023-full.py
  python scripts/sync-atalay-ithal-2023-katalog.py [dry|apply]
"""
from __future__ import annotations

import importlib.util
import json
import re
import sys
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PDF_JSON = ROOT / "scripts" / "data" / "atalay-ithal-2023-full.json"
REPORT = ROOT / "scripts" / "data" / "atalay-ithal-2023-sync-rapor.json"
DEPTS = ("hazirlik", "servis", "sogutma", "pisirme", "icecek", "kahve")
KAYNAK = "atalay-ithal-2023"
SATIS = Decimal("0.50")
ISKONTO = 50  # listeye göre satış oranı %50 (=%55 iskonto × %10 kâr)
KDV = Decimal("1.20")
PREFIX = re.compile(r"^(058|197|199|208|298|473|8850|9860|9885|9890)\.?")

spec = importlib.util.spec_from_file_location(
    "apply_csa", ROOT / "scripts" / "apply-csa-katalog.py"
)
apply_csa = importlib.util.module_from_spec(spec)
assert spec.loader
spec.loader.exec_module(apply_csa)
fetch_kur = apply_csa.fetch_kur
fmt_try = apply_csa.fmt_try


def nk(s: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(s).upper().replace("İ", "I"))


def money(d: Decimal) -> Decimal:
    return d.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def lira(d: Decimal) -> int:
    return int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def load_pdf() -> dict[str, dict]:
    """nk → item; ayrıca önde sayısal kod / kısa alias indexlenir."""
    items = {}
    aliases: dict[str, dict] = {}
    for u in json.loads(PDF_JSON.read_text(encoding="utf-8"))["urunler"]:
        key = nk(u["kod"])
        items[key] = u
        # "08208 - CAM POT" → 08208; "600091 (K120S)" → 600091
        m = re.match(r"^(\d{4,7})\b", str(u["kod"]).strip())
        if m:
            aliases[nk(m.group(1))] = u
        # "XB-613 G" → XB613G already via nk; also XF043 without dash
        m2 = re.match(r"^([A-Z]{1,6}-\d{2,5})\b", str(u["kod"]).strip(), re.I)
        if m2:
            aliases[nk(m2.group(1))] = u
    items.update({k: v for k, v in aliases.items() if k not in items})
    return items


def candidate_keys(row: dict) -> list[str]:
    raw: list[str] = []
    for f in ("sku", "model", "marka_urun_kodu", "pdf_kod"):
        v = row.get(f)
        if not v:
            continue
        s = str(v).strip()
        raw += [s, PREFIX.sub("", s), s.replace(".", "-"), PREFIX.sub("", s).replace(".", "-")]
        # leading digits
        m = re.match(r"^(?:\d+\.)?(\d{4,7})\b", PREFIX.sub("", s))
        if m:
            raw.append(m.group(1))
        m = re.match(r"^(\d{4,7})\b", s)
        if m:
            raw.append(m.group(1))
        # parenthetical model K120S
        m = re.search(r"\(([A-Z0-9\-]+)\)", s, re.I)
        if m:
            raw.append(m.group(1))
        # "10380 - EXCELSO" / "08208 - CAM POT"
        m = re.match(r"^(\d{4,7})\s*-", s)
        if m:
            raw.append(m.group(1))
        # strip after space dash description in model
        if " - " in s:
            raw.append(s.split(" - ")[0].strip())
            raw.append(s.split(" - ")[-1].strip())

    name = str(row.get("name") or "")
    blob = name + " " + str(row.get("model") or "")
    for m in re.finditer(r"\b(X[A-Z]{1,5}[-.\s]?\d{2,5}\s?G?)\b", blob, re.I):
        raw.append(m.group(1))
    for m in re.finditer(r"\b(XE[A-Z]{0,3}-?\d{2,4}[A-Z0-9.\-]*)\b", blob, re.I):
        raw.append(m.group(1))
    for m in re.finditer(r"\b(NO\s*\d+[A-Z0-9.\-]*)\b", blob, re.I):
        raw.append(m.group(1))
    for m in re.finditer(r"\b(E\d{2}\s*(?:UP\s*)?[SA]\s*/\s*\d+(?:\s*Tall\s*Cup)?)\b", blob, re.I):
        raw.append(m.group(1))
    for m in re.finditer(r"\b(EECH[-.\s]?HC\d*|XEBHC[-.\s]?HC[A-Z0-9]*)\b", blob, re.I):
        raw.append(m.group(1))

    sku = str(row.get("sku") or "")
    k = nk(sku)
    if k.startswith("VS") and len(k) > 2:
        rest = k[2:]
        if rest and not rest.startswith(("X", "M", "TL", "S")):
            raw.append("V" + rest)

    blob_sku = sku + " " + str(row.get("model") or "") + " " + name
    # Bakertop 6/10 → XEBC; 16 → XEBL
    m = re.search(r"XBC(\d+)\.?(E1|EP|GP|EU)?", blob_sku, re.I)
    if m:
        n, suf = m.group(1), (m.group(2) or "").upper()
        if n == "16":
            if suf == "E1":
                raw += ["XEBL-16EU-E1RS", "XEBC-16EU-E1RS"]
            elif suf == "EP":
                raw += ["XEBL-16EU-YPRS", "XEBC-16EU-YPRS"]
            elif suf == "GP":
                raw += ["XEBL-16EU-GPRS", "XEBC-16EU-GPRS"]
            elif suf == "EU":
                raw += ["XEBTL-16EU", "XEBPL-16EU-D"]
        elif n in ("08", "8", "12"):
            raw.append(f"XEBPC-{n.zfill(2)}EU-B")
        else:
            if suf == "E1":
                raw.append(f"XEBC-{n}EU-E1RM")
            elif suf == "EP":
                raw.append(f"XEBC-{n}EU-EPRM")
            elif suf == "GP":
                raw.append(f"XEBC-{n}EU-GPRM")
    # ChefTop 5/7/10 → XEVC; 20 → XEVL
    m = re.search(r"\bX(0?511|0?711|1011|1021|2011|2021)\.(E1|EP|EG|GP)\b", blob_sku, re.I)
    if m:
        raw_n, suf = m.group(1), m.group(2).upper()
        n = raw_n.zfill(4) if len(raw_n) <= 3 else raw_n
        if n.startswith("20"):
            if suf == "E1":
                raw.append(f"XEVL-{n}-E1RS")
            elif suf == "EP":
                raw.append(f"XEVL-{n}-YPRS")
            elif suf in ("EG", "GP"):
                raw.append(f"XEVL-{n}-GPRS")
        else:
            if suf == "E1":
                raw.append(f"XEVC-{n}-E1RM")
            elif suf == "EP":
                raw.append(f"XEVC-{n}-EPRM")
            elif suf in ("EG", "GP"):
                raw.append(f"XEVC-{n}-GPRM")
    # Cheflux XV513G → XV-513 G
    m = re.search(r"\bXV[-]?(\d+)\s*G\b", blob_sku, re.I)
    if m:
        raw.append(f"XV-{m.group(1)} G")
        raw.append(f"XV-{m.group(1)}G")
        raw.append(f"XV{m.group(1)}G")
    m = re.search(r"\bXV[-]?(\d+)\b", blob_sku, re.I)
    if m:
        raw.append(f"XV-{m.group(1)}")

    m = re.search(r"XFT0?(\d+)", blob_sku, re.I)
    if m:
        raw.append(f"XFT-{m.group(1).zfill(3)}")
        raw.append(f"XF-{m.group(1).zfill(3)}")
    # EECH-HC23 / XEBHC-HCEU
    if re.search(r"EECH|XEBHC", blob_sku, re.I):
        raw.append("XEBHC-HCEU")
        raw.append("EECH-HC23")

    seen: set[str] = set()
    out: list[str] = []
    for c in raw:
        kk = nk(c)
        if kk and kk not in seen and len(kk) >= 2:
            seen.add(kk)
            out.append(kk)
    return out


def match_pdf(row: dict, pdf: dict[str, dict]) -> dict | None:
    for k in candidate_keys(row):
        if k in pdf:
            return pdf[k]
    return None


def is_atalay_ithal_row(row: dict) -> bool:
    src = str(row.get("kaynak_fiyat_listesi") or "").lower()
    if "atalay" in src and "ithal" in src:
        return True
    if str(row.get("brand") or "") == "Sayl":
        return True
    return False


def price_fields(row: dict, liste: float, kur: Decimal) -> None:
    satis = money(Decimal(str(liste)) * SATIS)
    net = lira(satis * kur)
    fiyat = lira(Decimal(net) * KDV)
    row["liste_fiyati_eur"] = float(liste)
    row["satis_fiyati_eur"] = float(satis)
    row["satis_eur_indirimli"] = float(satis)
    row["satis_oran"] = float(SATIS)
    row["iskonto_oran"] = ISKONTO
    row["equsto_kar_oran"] = 10
    row["kur_eur_try"] = float(kur)
    row["kdv_oran"] = 20
    row["fiyat_tl_net"] = net
    row["fiyat_tl"] = fiyat
    row["price"] = f"{fmt_try(fiyat)} KDV dahil"
    row["para_birimi"] = "EUR"
    row["fiyat_kaynak"] = KAYNAK
    row["kaynak_fiyat_listesi"] = KAYNAK
    row["fiyat_bekleniyor"] = False
    row.pop("cafe_fiyat_kdv_dahil", None)
    name = row.get("name") or ""
    row["specs"] = f"{name}\nFiyat (KDV dahil): {fmt_try(fiyat)}"
    to = row.get("teknik_ozellikler")
    if isinstance(to, list):
        row["teknik_ozellikler"] = [
            re.sub(r"^Stok:\s*", "Ürün kodu: ", str(x)) for x in to
        ]


def write_dept(path: Path, rows: list, pretty: bool) -> None:
    if pretty:
        text = json.dumps(rows, ensure_ascii=False, indent=2) + "\n"
    else:
        text = json.dumps(rows, ensure_ascii=False, separators=(",", ":")) + "\n"
    path.write_text(text.replace("\r\n", "\n"), encoding="utf-8")


def main(mode: str) -> None:
    kur, kur_tarih = fetch_kur()
    pdf = load_pdf()
    updated: list[dict] = []
    removed: list[dict] = []
    matched_pdf_keys: set[str] = set()

    for dept in DEPTS:
        path = ROOT / "public" / "data" / "dept" / f"{dept}.json"
        if not path.exists():
            continue
        raw = path.read_text(encoding="utf-8")
        pretty = raw.startswith("[\n") or raw.startswith("[\r\n")
        rows = json.loads(raw)
        new_rows: list = []
        changed = False
        for row in rows:
            if not is_atalay_ithal_row(row):
                new_rows.append(row)
                continue
            hit = match_pdf(row, pdf)
            if not hit:
                removed.append(
                    {
                        "sku": row.get("sku"),
                        "brand": row.get("brand"),
                        "name": row.get("name"),
                        "id": row.get("id"),
                        "dept": dept,
                        "eski_kaynak": row.get("kaynak_fiyat_listesi"),
                        "eski_fiyat_tl": row.get("fiyat_tl"),
                    }
                )
                changed = True
                continue
            price_fields(row, float(hit["eur"]), kur)
            row["pdf_kod"] = hit["kod"]
            row["pdf_sayfa"] = hit["sayfa"]
            matched_pdf_keys.add(nk(hit["kod"]))
            # also mark numeric alias
            m = re.match(r"^(\d{4,7})\b", str(hit["kod"]))
            if m:
                matched_pdf_keys.add(nk(m.group(1)))
            updated.append(
                {
                    "sku": row.get("sku"),
                    "brand": row.get("brand"),
                    "pdf_kod": hit["kod"],
                    "liste_eur": hit["eur"],
                    "fiyat_tl": row["fiyat_tl"],
                }
            )
            new_rows.append(row)
            changed = True
        if mode == "apply" and changed:
            write_dept(path, new_rows, pretty)
            print("wrote", path.name)

    pdf_only = [
        {"kod": u["kod"], "eur": u["eur"], "sayfa": u["sayfa"]}
        for k, u in pdf.items()
        if k not in matched_pdf_keys
        and not re.match(r"^\d{4,7}$", k)  # skip pure numeric alias keys in listing
    ]
    # dedupe pdf_only by nk(kod)
    seen = set()
    pdf_only_u = []
    for x in pdf_only:
        kk = nk(x["kod"])
        if kk in seen:
            continue
        seen.add(kk)
        pdf_only_u.append(x)

    report = {
        "kur": float(kur),
        "kur_tarih": kur_tarih,
        "formul": "liste × 0.50 (%55 iskonto × %10 kâr) × kur × 1.20 KDV",
        "kaynak_pdf": str(PDF_JSON),
        "guncellenen": updated,
        "kaldirilan": removed,
        "pdf_sitede_yok": pdf_only_u,
        "sayilar": {
            "guncellenen": len(updated),
            "kaldirilan": len(removed),
            "pdf_sitede_yok": len(pdf_only_u),
            "pdf_toplam": len({nk(u["kod"]) for u in json.loads(PDF_JSON.read_text(encoding="utf-8"))["urunler"]}),
        },
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        "kur", kur, kur_tarih,
        "guncellenen", len(updated),
        "kaldirilan", len(removed),
        "pdf_sitede_yok", len(pdf_only_u),
    )
    from collections import Counter
    print("kaldirilan marka", Counter(r["brand"] for r in removed))
    print("guncellenen marka", Counter(r["brand"] for r in updated))
    print("KALDIRILAN ornek:", [f"{r['brand']}:{r['sku']}" for r in removed[:25]])
    if mode != "apply":
        print("(dry — dosya yazılmadı)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "dry")
