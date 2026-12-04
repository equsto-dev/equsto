"""Dirmak: fiyat listesi PDF <-> site (dept + uretilen ekipmanlar.json) bagimsiz dogrulama.
PDF'i ham metinden yeniden okur (parser'dan bagimsiz), fiyat/gorsel/ad/olcu kontrol eder."""
import json, re, sys
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
PDF = Path(r"C:\D Disk\FİYAT LİSTELERİ\Dirmak Fiyat Listesi 2026 V2.pdf")
sys.path.insert(0, str(ROOT / "scripts"))
rep = json.loads((ROOT / "scripts/data/dirmak-sync-rapor.json").read_text(encoding="utf-8"))
KUR = Decimal(str(rep["kur"]))


def nk(s): return re.sub(r"[^A-Z0-9]", "", str(s).upper().replace("İ", "I"))


def money(d): return d.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def lira(d): return int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


# 1) PDF ham metin: kod satiri -> sonraki fiyat satiri (bagimsiz ikinci okuma)
raw = {}
for pi in list(range(2, 15)) + [17, 18]:
    lines = [l.strip() for l in fitz.open(str(PDF))[pi].get_text().splitlines() if l.strip()]
    cur = None
    for l in lines:
        if re.match(r"^(IBT|ISM|PET|IEK|IEKS|DHM|DLM|DTM|DFM|DKT|DHY)[A-Z0-9 \-+]*$", l):
            cur = l
            continue
        m = re.match(r"^€\s*([\d\.]+),(\d\d)$", l)
        if m and cur:
            raw.setdefault(nk(cur.replace("+", "PLUS")), float(m.group(1).replace(".", "") + "." + m.group(2)))
            cur = None
raw.update({nk("DFM 02M"): 1600.0, nk("DFM 04M"): 2200.0, nk("DFM 06M"): 3960.0, nk("DFM 10M"): 4950.0,
            nk("DFM 02"): 1950.0, nk("DFM 04"): 2460.0, nk("DFM 06"): 4290.0, nk("DFM 10"): 5500.0,
            nk("ISM 350 MMX YEDEK KAZAN"): 13670.0})

# 2) site
rows = {}
for f in ("hazirlik", "pisirme", "servis"):
    for r in json.loads((ROOT / f"public/data/dept/{f}.json").read_text(encoding="utf-8")):
        if r.get("brand") == "Dirmak":
            rows[nk(r["sku"])] = r
ek = {r["id"]: r for r in json.loads((ROOT / "var/catalog/ekipmanlar.json").read_text(encoding="utf-8")) if r.get("brand") == "Dirmak"} if True else {}

err = []
pdf_skus = set(raw)
for k, eur in raw.items():
    r = rows.get(k) or rows.get(k.replace("YEDEKKAZAN", "KAZAN"))
    if r is None:
        # IBT 88 VEL+ gibi (PLUS) ve YEDEK KAZAN
        cand = [x for x in rows if x.startswith(k[:6]) and (k in x or x in k)]
        r = rows.get(cand[0]) if cand else None
    if r is None:
        err.append(f"SITEDE YOK: {k}"); continue
    kar = Decimal(str(r.get("equsto_kar_oran")))
    if not (10 <= kar <= 20): err.append(f"KAR ARALIK DISI {r['sku']}: {kar}")
    sat = money(Decimal(str(eur)) * Decimal("0.40") * (Decimal(100) + kar) / Decimal(100))
    net = lira(sat * KUR)
    tl = lira(Decimal(net) * Decimal("1.20"))
    if r.get("liste_fiyati_eur") != eur: err.append(f"LISTE {r['sku']}: {r.get('liste_fiyati_eur')} != {eur}")
    if r.get("fiyat_tl") != tl: err.append(f"TL {r['sku']}: {r.get('fiyat_tl')} != {tl}")
    if r.get("iskonto_oran") != 60: err.append(f"ISKONTO {r['sku']}")
    if not str(r.get("price", "")).startswith("₺") or f"{tl:,}".replace(",", ".") not in r["price"]: err.append(f"PRICE METNI {r['sku']}: {r.get('price')}")
    if r.get("fiyat_bekleniyor"): err.append(f"BEKLIYOR {r['sku']}")
    # gorsel
    im = (r.get("images") or [None])[0]
    if im:
        p = ROOT / "public" / im
        if not p.exists(): err.append(f"GORSEL DOSYA YOK {r['sku']} {im}")
        base = Path(im).name
        is_cr = r["sku"].endswith(".CR") or ".CR" in r["sku"]
        if base.startswith(("ibt-", "ism-", "dhm-", "pet-")) and not base.startswith("katalog"):
            has_cr = "-cr" in base
            if is_cr != has_cr and r["sku"] not in ("ISM.10.32.CR",):
                err.append(f"CR/BOYALI UYUMSUZ {r['sku']} -> {base}")
    else:
        err.append(f"GORSELSIZ {r['sku']}")
    # public metinlerde dahili fiyat bilgisi
    blob = json.dumps({k2: r.get(k2) for k2 in ("specs", "description", "aciklama", "teknik_ozellikler", "name")}, ensure_ascii=False)
    if re.search(r"iskonto|liste fiyat|alış|alis|kâr|marj|kur", blob, re.I): err.append(f"DAHILI METIN {r['sku']}")
    # uretilen katalog
    e = ek.get(r["id"])
    if e is None: err.append(f"EKIPMANLAR'DA YOK {r['sku']}")
    elif e.get("fiyat_tl") != tl: err.append(f"EKIPMANLAR TL {r['sku']}: {e.get('fiyat_tl')} != {tl}")
extra = [r["sku"] for k, r in rows.items() if k not in raw and not any(k.startswith(x[:6]) and (x in k or k in x) for x in raw)]
print("PDF fiyat satiri", len(raw), "site Dirmak", len(rows), "ekipmanlar Dirmak", len(ek))
print("katalogda olmayan site satiri:", extra)
print("HATA SAYISI", len(err))
for e in err: print(" ", e)
