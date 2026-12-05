"""Sayl ürünleri ← ATALAY İTHAL 2023-1.pdf (s.71–88).

Katalogda olanlar: liste × 0.45 (%55 iskonto) × TCMB EUR × 1.20 KDV.
Katalogda olmayan site satırları kaldırılır. PDF'te olup sitede olmayanlar rapora yazılır.

Kullanim:
  python scripts/parse-atalay-ithal-sayl.py
  python scripts/apply-sayl-atalay-ithal-2023.py [dry|apply]
"""
from __future__ import annotations

import importlib.util
import json
import re
import sys
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PDF_JSON = ROOT / "scripts" / "data" / "atalay-ithal-2023-sayl.json"
REPORT = ROOT / "scripts" / "data" / "sayl-atalay-ithal-2023-rapor.json"
DEPTS = ("hazirlik", "servis", "sogutma", "pisirme", "icecek")
KAYNAK = "atalay-ithal-2023"
SATIS_ORAN = Decimal("0.45")
ISKONTO = 55
KDV = Decimal("1.20")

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


def pdf_key_for_site_sku(sku: str) -> str | None:
    """Site SKU → PDF nk. VS8N/VS10N… → V8N/V10N (Standart Line)."""
    k = nk(sku)
    if k.startswith("VS") and len(k) > 2:
        # VS8N → V8N, VS10NP → V10NP (not VX/VM/VTL)
        rest = k[2:]
        if rest and not rest.startswith(("X", "M", "TL", "S")):
            return "V" + rest
    return k


def load_pdf() -> dict[str, dict]:
    raw = json.loads(PDF_JSON.read_text(encoding="utf-8"))
    return {nk(u["kod"]): u for u in raw["urunler"]}


def price_fields(row: dict, liste: float, kur: Decimal) -> None:
    satis = money(Decimal(str(liste)) * SATIS_ORAN)
    net = lira(satis * kur)
    fiyat = lira(Decimal(net) * KDV)
    row["liste_fiyati_eur"] = float(liste)
    row["satis_fiyati_eur"] = float(satis)
    row["satis_eur_indirimli"] = float(satis)
    row["satis_oran"] = float(SATIS_ORAN)
    row["iskonto_oran"] = ISKONTO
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
    row.pop("equsto_kar_oran", None)
    # specs: ürün adı + KDV dahil fiyat (dahili iskonto yok)
    name = row.get("name") or ""
    row["specs"] = f"{name}\nFiyat (KDV dahil): {fmt_try(fiyat)}"
    # Stok: → Ürün kodu:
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
    updated: list[str] = []
    removed: list[dict] = []
    kept_skus: set[str] = set()
    by_file: dict[str, tuple[list, bool]] = {}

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
            if str(row.get("brand") or "") != "Sayl":
                new_rows.append(row)
                continue
            sku = str(row.get("sku") or "")
            key = pdf_key_for_site_sku(sku)
            hit = pdf.get(key) if key else None
            if not hit:
                removed.append(
                    {
                        "sku": sku,
                        "name": row.get("name"),
                        "id": row.get("id"),
                        "dept": dept,
                        "eski_fiyat": row.get("fiyat_tl"),
                    }
                )
                changed = True
                continue
            price_fields(row, float(hit["eur"]), kur)
            row["pdf_kod"] = hit["kod"]
            updated.append(sku)
            kept_skus.add(nk(hit["kod"]))
            kept_skus.add(nk(sku))
            new_rows.append(row)
            changed = True
        by_file[dept] = (new_rows, pretty)
        if mode == "apply" and changed:
            write_dept(path, new_rows, pretty)
            print("wrote", path.name)

    pdf_only = [
        {"kod": u["kod"], "eur": u["eur"], "sayfa": u["sayfa"]}
        for k, u in pdf.items()
        if k not in kept_skus
    ]
    report = {
        "kur": float(kur),
        "kur_tarih": kur_tarih,
        "formul": "liste × 0.45 (%55 iskonto) × kur × 1.20 KDV",
        "kaynak": KAYNAK,
        "guncellenen": sorted(set(updated)),
        "kaldirilan": removed,
        "pdf_sitede_yok": pdf_only,
        "sayilar": {
            "guncellenen": len(set(updated)),
            "kaldirilan": len(removed),
            "pdf_sitede_yok": len(pdf_only),
        },
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        "kur",
        kur,
        kur_tarih,
        "guncellenen",
        len(set(updated)),
        "kaldirilan",
        len(removed),
        "pdf_sitede_yok",
        len(pdf_only),
    )
    print("KALDIRILAN:", [r["sku"] for r in removed])
    if mode != "apply":
        print("(dry — dosya yazılmadı, sadece rapor)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "dry")
