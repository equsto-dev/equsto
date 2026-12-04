"""Dirmak Fiyat Listesi 2026 V2.pdf -> scripts/data/dirmak-fiyat-2026.json
Liste fiyati EUR. Satis = liste x 0.40 (%60 iskonto) x 1.10, KDV ayrica (apply-dirmak-katalog.py).
"""
import json
import re
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parent.parent
PDF = Path(r"C:\D Disk\FİYAT LİSTELERİ\Dirmak Fiyat Listesi 2026 V2.pdf")
OUT = ROOT / "scripts/data/dirmak-fiyat-2026.json"

CODE = re.compile(r"^(?:IBT|ISM|PET|IEK|IEKS|DHM|DLM|DTM|DFM|DKT|DHY)[A-Z0-9 \-+]*$")
PRICE = re.compile(r"^€\s*([\d\.]+),(\d\d)\s*$")
SKIP = {"KOD", "AÇIKLAMA", "FİYAT (€)", "AKSESUARLAR", "SPARE BOWL"}


def eur(m):
    return int(m.group(1).replace(".", "")) + int(m.group(2)) / 100


def dims_of(line):
    m = re.search(r"(\d+)\s*x\s*(\d+)\s*x\s*(\d+)", line)
    return [int(x) for x in m.groups()] if m else None


def kg_of(line):
    m = re.search(r"AĞIRLIK\s*:\s*(\d+)", line)
    return int(m.group(1)) if m else None


def parse_sequence(pages):
    items = []
    cur = None
    group = []
    cap = ""
    for pno, lines in pages:
        group = []
        for ln in lines:
            s = ln.strip()
            if not s or s in SKIP or s.startswith(("10025 Sokak", "Tel:", "www.dirmak")):
                continue
            m = re.match(r"^(\d+)\s*LİTRE(?:\s*-?\s*(\d+)\s*KG UN)?", s)
            if m:
                cap = s
                group = []
                continue
            if CODE.match(s):
                # yeni urun (fiyatsiz basliklar/alt yazilar sonda elenir)
                cur = {"kod": re.sub(r"\s+", " ", s), "sayfa": pno, "aciklama": [], "eur": None, "kapasite": cap}
                items.append(cur)
                group.append(cur)
                continue
            pm = PRICE.match(s)
            if pm:
                if cur is not None and cur["eur"] is None:
                    cur["eur"] = eur(pm)
                continue
            if s.startswith("ÖLÇÜLER"):
                d = dims_of(s)
                for it in group:
                    if d and "olcu" not in it:
                        it["olcu"] = d
                continue
            if s.startswith("AĞIRLIK"):
                kg = kg_of(s)
                for it in group:
                    if kg and "agirlik" not in it:
                        it["agirlik"] = kg
                group = []
                continue
            if cur is not None and cur["eur"] is None:
                cur["aciklama"].append(s)
    return items


def main():
    d = fitz.open(str(PDF))
    pages = []
    for i in list(range(2, 15)) + [17, 18]:  # sayfa 3-15, 18-19 (sirali liste)
        pages.append((i + 1, d[i].get_text().splitlines()))
    items = parse_sequence(pages)
    items = [it for it in items if it["eur"]]
    for it in items:
        it["aciklama"] = " ".join(it["aciklama"]).replace(" ,", ",").strip()
    # kapasite basliklari olmayan manuel kayitlar
    items.append({"kod": "ISM 350 MMX YEDEK KAZAN", "sayfa": 11, "aciklama": "ISM 350 MMX Mobil Mikser Yedek Kazanı", "eur": 13670.0, "olcu": [1200, 1200, 1100], "agirlik": 350, "kapasite": ""})
    # konveksiyonlu firinlar (sayfa 16 manuel, 17 dijital) - tablo duzeni
    ovens = [
        ("DFM 02M", 1600.0, [510, 700, 560], 48), ("DFM 04M", 2200.0, [750, 795, 560], 62),
        ("DFM 06M", 3960.0, [945, 860, 815], 115), ("DFM 10M", 4950.0, [945, 860, 1135], 140),
        ("DFM 02", 1950.0, [510, 700, 560], 48), ("DFM 04", 2460.0, [750, 795, 560], 62),
        ("DFM 06", 4290.0, [945, 860, 815], 115), ("DFM 10", 5500.0, [945, 860, 1135], 140),
    ]
    for k, (kod, e, o, kg) in enumerate(ovens):
        items.append({"kod": kod, "sayfa": 16 if k < 4 else 17, "aciklama": "Manuel Elektrikli Konveksiyonlu Patisserie Fırını" if k < 4 else "Dijital Elektrikli Konveksiyonlu Patisserie Fırını", "eur": e, "olcu": o, "agirlik": kg, "kapasite": ""})
    # tekrar kodlari ayikla
    seen = {}
    for it in items:
        seen.setdefault(it["kod"], []).append(it)
    dup = {k: [x["eur"] for x in v] for k, v in seen.items() if len(v) > 1}
    OUT.write_text(json.dumps({"kaynak": "Dirmak Fiyat Listesi 2026 V2.pdf", "para_birimi": "EUR", "urunler": items, "tekrar": dup}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(len(items), "urun", "tekrar", dup)


if __name__ == "__main__":
    main()
