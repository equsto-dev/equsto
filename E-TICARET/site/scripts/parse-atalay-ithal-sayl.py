"""ATALAY İTHAL 2023-1.pdf sayfa 71-88 (Sayl teşhir) → scripts/data/atalay-ithal-2023-sayl.json"""
from __future__ import annotations

import json
import re
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parent.parent
PDF = Path(r"C:\D Disk\FİYAT LİSTELERİ\ATALAY  İTHAL 2023-1.pdf")
OUT = ROOT / "scripts" / "data" / "atalay-ithal-2023-sayl.json"

CODE = re.compile(r"^[A-Z][A-Z0-9\-]{1,20}$")
PRICE = re.compile(r"^([\d\.]+)\s*EURO$", re.I)
SKIP = {
    "EURO", "GN", "AISI", "RGB", "LED", "BLK2", "XL", "BLACK", "CHROME",
    "HONDA",  # also a product — keep via allow
}


def parse_euro(raw: str) -> float:
    raw = raw.strip()
    if "," in raw:
        return float(raw.replace(".", "").replace(",", "."))
    parts = raw.split(".")
    if len(parts) == 2 and len(parts[1]) == 3:
        return float(parts[0] + parts[1])
    return float(raw)


def nk(s: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(s).upper().replace("İ", "I"))


def main() -> None:
    doc = fitz.open(str(PDF))
    items: list[dict] = []
    seen: set[str] = set()
    for pi in range(70, 88):  # 71-88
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
            # section footer / next title ends table loosely
            if ln in {"Pak Line", "Compak", "Tower", "Honda", "XL Line", "Block Line",
                      "Maxiself Line", "Splendid Line", "Buffet 360 Line", "Vitrina Alegria",
                      "Topping Box Line", "Shark Line", "Self Servis Line", "Standart Line",
                      "Dos Pisos Line"} or ln.startswith("Tapas") or ln.startswith("Shark "):
                # keep scanning; these can appear mid-page
                pass
            m = PRICE.match(ln)
            if m and cur:
                eur = parse_euro(m.group(1))
                key = nk(cur)
                if key not in seen:
                    seen.add(key)
                    items.append({"kod": cur, "eur": eur, "sayfa": pi + 1})
                cur = None
                continue
            if CODE.match(ln) and not PRICE.match(ln):
                # model code starts a row (after Fiyat header)
                # skip pure header leftovers
                if ln in {"Model", "Kapasite", "Erişim", "Isı", "Voltaj", "Fiyat"}:
                    continue
                cur = ln
                continue
            # non-code field under current model — keep cur
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        json.dumps(
            {
                "kaynak": str(PDF),
                "para_birimi": "EUR",
                "sayfa_araligi": "71-88",
                "marka": "Sayl",
                "urunler": items,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print("urun", len(items))
    for it in items:
        print(it["sayfa"], it["kod"], it["eur"])


if __name__ == "__main__":
    main()
