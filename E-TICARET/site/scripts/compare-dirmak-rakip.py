"""Dirmak: bizim fiyat ile rakip siteler (dirmak-rakip-fiyat.json) karsilastirmasi.
Rakip fiyatlari KDV dahil kabul edilir. Carpan = rakip KDV'siz / (liste x 0.40 x kur)."""
import json, re, statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
rep = json.loads((ROOT / "scripts/data/dirmak-sync-rapor.json").read_text(encoding="utf-8"))
KUR = float(rep["kur"])


def nk(s): return re.sub(r"[^A-Z0-9]", "", str(s).upper().replace("İ", "I").replace("+", "PLUS"))


ours = {}
for f in ("hazirlik", "pisirme", "servis"):
    for r in json.loads((ROOT / f"public/data/dept/{f}.json").read_text(encoding="utf-8")):
        if r.get("brand") == "Dirmak" and r.get("liste_fiyati_eur"):
            ours[nk(r["sku"])] = r
PREF = re.compile(r"^(IBT|ISM|PET|DHM|DLM|DTM|DFM|DKT|DHY|IEKS|IEK)")


def code_of(e):
    cands = []
    sku = re.sub(r"^\d+[\.\s]+", "", e.get("sku") or "")
    cands.append(sku)
    words = re.sub(r"[,;()]", " ", (e.get("title") or "")).upper().split()
    best = None
    for src in (cands, [None]):
        if src[0] is not None:
            k = nk(src[0])
            if k in ours: return k
            continue
        for i, w in enumerate(words):
            if not PREF.match(w): continue
            for j in range(1, 5):
                k = nk(" ".join(words[i:i + j]))
                if k in ours and (best is None or len(k) > len(best)): best = k
    return best


dropped = []
rows = {}  # k -> {site: price}
unmatched = {}
for site, items in json.loads((ROOT / "scripts/data/dirmak-rakip-fiyat.json").read_text(encoding="utf-8")).items():
    for e in items:
        if not e.get("price") or e["url"].rstrip("/").endswith("/dirmak"): continue
        k = code_of(e)
        if not k:
            unmatched.setdefault(site, []).append(e.get("title"))
            continue
        # ayni sitede birden fazla kayit: en dusugu al (EN/RU kopyalari ayni fiyat)
        price = e["price"] / 100 if site == "dinamikmarket" else e["price"]  # Dinamik JSON'u kurus cinsinden
        r0 = ours[k]
        m0 = price / 1.2 / (r0["liste_fiyati_eur"] * 0.40 * KUR)
        if m0 < 0.9 or m0 > 2.0:  # yanlis eslesme/anormal fiyat
            dropped.append((site, r0["sku"], e.get("title"), price, round(m0, 3)))
            continue
        cur = rows.setdefault(k, {})
        cur[site] = min(cur.get(site, 1e18), price)

out = []
for k, r in ours.items():
    comp = rows.get(k, {})
    liste = r["liste_fiyati_eur"]
    base = liste * 0.40 * KUR  # %60 iskontolu alis (KDV'siz TL)
    mult = {s: round(p / 1.2 / base, 3) for s, p in comp.items()}
    out.append({"sku": r["sku"], "name": r["name"], "liste": liste, "bizim": r["fiyat_tl"], "rakip": comp, "carpan": mult})

json.dump(out, open(ROOT / "scripts/data/dirmak-rakip-karsilastirma.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
withc = [x for x in out if x["rakip"]]
print("bizim", len(out), "rakipli", len(withc), "rakipsiz", len(out) - len(withc))
sites = sorted({s for x in out for s in x["rakip"]})
print("site basina: ", {s: sum(1 for x in out if s in x["rakip"]) for s in sites})
for s in sites:
    v = [x["carpan"][s] for x in out if s in x["carpan"]]
    print(f"{s:14s} n={len(v):3d} medyan carpan={statistics.median(v):.3f} min={min(v):.3f} max={max(v):.3f}")
allm = [m for x in out for m in x["carpan"].values()]
print("tum rakipler medyan carpan", round(statistics.median(allm), 3))
mins = [min(x["carpan"].values()) for x in withc]
print("urun basina en dusuk rakip carpani: medyan", round(statistics.median(mins), 3), "min", min(mins), "max", max(mins))
print("bizden ucuz rakibi olan urun:", sum(1 for x in withc if min(x["carpan"].values()) < 1.10), "/", len(withc))
print("atilan (anormal/yanlis eslesme):", len(dropped))
for d in dropped: print("  ", d)
print("--- sabit carpan senaryolari (en ucuz rakibe gore, rakibi olan urunler) ---")
for m in (1.10, 1.12, 1.15, 1.18, 1.20):
    cheaper = sum(1 for x in withc if m <= min(x["carpan"].values()) + 1e-9)
    print(f"carpan {m:.2f} (kar %{round((m-1)*100)}): tum rakiplerden ucuz/esit {cheaper}/{len(withc)}; en az bir rakibi gecen {len(withc)-cheaper}")
