"""ATALAY İTHAL 2023-1.pdf → scripts/data/atalay-ithal-2023-full.json (tüm markalar)."""
from __future__ import annotations

import json
import re
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parent.parent
PDF = Path(r"C:\D Disk\FİYAT LİSTELERİ\ATALAY  İTHAL 2023-1.pdf")
OUT = ROOT / "scripts" / "data" / "atalay-ithal-2023-full.json"
SAYL = ROOT / "scripts" / "data" / "atalay-ithal-2023-sayl.json"

PRICE = re.compile(r"^([\d\.]+)\s*EURO$", re.I)
# gerçek model kodu: harf içerir veya 5+ haneli sayı; kg/mm değil
MODEL = re.compile(
    r"^(?:"
    r"[A-Z]{1,6}[A-Z0-9.\-/]{1,30}"  # CK6L, XEVC-0311-EPRM, PAK-RAA, E98
    r"|NO\s*\d+[A-Z0-9.\- ]*"  # NO 11, NO 55 BF
    r"|E\d{2}(?:\s+UP)?(?:\s+[SA]\s*/\s*\d+(?:\s+Tall\s+Cup)?)?"  # E98 UP S/3
    r"|E\d{2}\s+[SA]\s*/\s*\d+"  # E61 S/1
    r"|LEO\s*\d+"
    r"|M2E|M100|MT100|EXCELSO(?:\s*T)?"
    r"|CB\s*\d+x\d+"
    r"|\d{5,7}(?:\s*-\s*[^\n]{0,40})?"  # Dito 600970 / 603797 - SIYAH
    r")$",
    re.I,
)
REJECT = re.compile(
    r"(kg\.?|mm\.?|Hz|kW|Lt\.?|rpm|GN\s|EURO|/saat|cm\.?)$",
    re.I,
)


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


def is_model(ln: str) -> bool:
    s = ln.strip()
    if s.upper() == "HONDA":
        return True
    if s.upper() in {
        "MODEL", "FIYAT", "KAPASITE", "VOLTAJ", "EURO", "BLACK", "CHROME",
        "XL", "LED", "AISI", "RGB",
    }:
        return False
    if re.fullmatch(r"\d{1,4}", s):
        return False
    if REJECT.search(s) and not re.match(r"^\d{5,7}", s):
        return False
    # Faema / Animo spaced models
    if re.match(r"^E\d{2}\b", s, re.I) and ("/" in s or "UP" in s.upper() or " " in s):
        return True
    if re.match(r"^(LEO|EXCELSO|M2E|M100|MT100|CB)\b", s, re.I):
        return True
    # Dito "600091 (K120S)" → keep as-is; also bare 5-7 digit
    if re.match(r"^\d{5,7}\b", s):
        return True
    return bool(MODEL.match(s))


def main() -> None:
    doc = fitz.open(str(PDF))
    items: dict[str, dict] = {}

    # Sayl + OCR Unox (görsel sayfalar)
    for path, tag in (
        (SAYL, "sayl"),
        (ROOT / "scripts" / "data" / "atalay-ithal-2023-ocr-unox.json", "ocr-unox"),
    ):
        if not path.exists():
            continue
        for u in json.loads(path.read_text(encoding="utf-8"))["urunler"]:
            items[nk(u["kod"])] = {
                "kod": u["kod"],
                "eur": u["eur"],
                "sayfa": u["sayfa"],
                "kaynak": tag,
            }

    for pi in range(doc.page_count):
        lines = [ln.strip() for ln in doc[pi].get_text().splitlines() if ln.strip()]
        in_table = False
        cur: str | None = None
        for ln in lines:
            if ln == "Fiyat" or (ln.startswith("Fiyat") and len(ln) < 12):
                in_table = True
                cur = None
                continue
            # inline kit price: "Kurulum Kiti XUC-001; 400 Euro"
            kit = re.search(r"\b([A-Z]{2,5}-\d{3})\s*;\s*([\d\.]+)\s*Euro", ln, re.I)
            if kit:
                kod, eur_s = kit.group(1), kit.group(2)
                key = nk(kod)
                if key not in items:
                    items[key] = {
                        "kod": kod.upper(),
                        "eur": parse_euro(eur_s),
                        "sayfa": pi + 1,
                        "kaynak": "kit-inline",
                    }
            if not in_table:
                continue
            m = PRICE.match(ln)
            if m and cur:
                eur = parse_euro(m.group(1))
                key = nk(cur)
                if key not in items:
                    items[key] = {
                        "kod": cur,
                        "eur": eur,
                        "sayfa": pi + 1,
                        "kaynak": "table",
                    }
                cur = None
                continue
            if is_model(ln):
                cur = ln
                continue
            # non-model field under current — keep cur

    # ekstra: satırda "KOD ... N.NNN EURO" (tek satır)
    for pi in range(doc.page_count):
        text = doc[pi].get_text()
        for m in re.finditer(
            r"\b([A-Z]{2,6}-?\d{2,4}[A-Z0-9.\-]{0,20})\s+[^\n]{0,80}?([\d\.]+)\s*EURO",
            text,
            re.I,
        ):
            kod, eur_s = m.group(1), m.group(2)
            if not is_model(kod):
                continue
            key = nk(kod)
            if key not in items:
                items[key] = {
                    "kod": kod,
                    "eur": parse_euro(eur_s),
                    "sayfa": pi + 1,
                    "kaynak": "inline",
                }

    out = {
        "kaynak": str(PDF),
        "para_birimi": "EUR",
        "urunler": sorted(items.values(), key=lambda x: (x["sayfa"], x["kod"])),
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print("urun", len(out["urunler"]))
    # spot checks
    for c in ["CK6L", "XEVC-0311-EPRM", "XEVC-0311-E1RM", "NO 11", "600970", "XF043", "XUC-001"]:
        print(c, items.get(nk(c)))


if __name__ == "__main__":
    main()
