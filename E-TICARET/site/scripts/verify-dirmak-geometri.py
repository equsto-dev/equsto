"""Dirmak PDF: kod <-> fiyat eslestirmesini SATIR GEOMETRISIYLE (y konumu) bagimsiz dogrular."""
import json, re, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
PDF = Path(r"C:\D Disk\FİYAT LİSTELERİ\Dirmak Fiyat Listesi 2026 V2.pdf")
CODE = re.compile(r"^(IBT|ISM|PET|IEK|IEKS|DHM|DLM|DTM|DFM|DKT|DHY)[A-Z0-9 \-+]*$")
PRICE = re.compile(r"^€\s*([\d\.]+),(\d\d)$")


def nk(s): return re.sub(r"[^A-Z0-9]", "", s.upper().replace("+", "PLUS"))


par = {nk(x["kod"]): x["eur"] for x in json.loads((ROOT / "scripts/data/dirmak-fiyat-2026.json").read_text(encoding="utf-8"))["urunler"]}
doc = fitz.open(str(PDF))
geo = {}
for pi in range(len(doc)):
    spans = []
    for b in doc[pi].get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            t = "".join(s["text"] for s in l["spans"]).strip()
            if t: spans.append((t, (l["bbox"][1] + l["bbox"][3]) / 2, l["bbox"][0]))
    codes = [s for s in spans if CODE.match(s[0])]
    prices = [s for s in spans if PRICE.match(s[0])]
    for t, y, x in codes:
        c = [p for p in prices if abs(p[1] - y) < 6 and p[2] > x]
        if len(c) == 1:
            m = PRICE.match(c[0][0])
            geo[nk(t)] = (float(m.group(1).replace(".", "") + "." + m.group(2)), pi + 1)
bad = [(k, par.get(k), v[0], v[1]) for k, v in geo.items() if k in par and par[k] != v[0]]
miss = [k for k in par if k not in geo]
print("geometri esleyen", len(geo), "parser", len(par))
print("FARKLI:", bad)
print("geometriyle bulunamayan (manuel/ozel):", miss)
