"""PDF kartindan (dusuk cozunurluk) veya gorselsiz CSA/Karacasan satirlari icin daha iyi gorsel bul.

Kaynak sirasi (kod eslesmesi once, sonra ayni urunun yakit/olcu kardesi):
  1. Cafemarkt Karacasan listesi (scripts/data/cm-import/karacasan-plp.json) - ayni urun kodu
  2. Kariyer Mutfak /csa marka sayfasi - ayni urun kodu
  3. Sitedeki ayni ad kalibina sahip, resmi gorselli kardes satir (LPG <-> Dogalgaz, olcu farki)

Kullanim: python scripts/find-better-csa-images.py dry|apply|crawl
"""
import glob
import hashlib
import io
import json
import re
import sys
import time
from pathlib import Path

import requests
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DEPT = sorted((ROOT / "public/data/dept").glob("*.json"))
CM = ROOT / "scripts/data/cm-import/karacasan-plp.json"
KARIYER = ROOT / "scripts/data/kariyermutfak-csa.json"
OUT_DIR = ROOT / "public/images/catalog/csa/web2"
REPORT = ROOT / "scripts/data/csa-gorsel-iyilestirme-rapor.json"
H = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36", "Accept-Language": "tr"}
CODE = re.compile(r"\b((?:KRCS|CS)\.[A-Z0-9]+(?:\.[A-Z0-9]+)*)\b", re.I)
MIN_W = 400


def crawl_kariyer():
    from bs4 import BeautifulSoup

    allp = {}
    for n in range(1, 30):
        r = requests.get(f"https://www.kariyermutfak.com/csa?sayfa={n}", headers=H, timeout=40)
        s = BeautifulSoup(r.text, "html.parser")
        new = 0
        for it in s.select(".productItem"):
            a = it.select_one("a[href]")
            if not a or a["href"] in allp:
                continue
            name = (it.select_one(".productName") or it.select_one(".productTitle") or a).get_text(" ", strip=True)
            pr = it.select_one(".currentPrice") or it.select_one(".discountedPrice") or it.select_one(".productPrice")
            img = it.select_one("img")
            allp[a["href"]] = {
                "url": "https://www.kariyermutfak.com" + a["href"],
                "name": name,
                "price": pr.get_text(" ", strip=True) if pr else None,
                "img": (img.get("data-original") or img.get("data-src") or img.get("src")) if img else None,
            }
            new += 1
        print("kariyer sayfa", n, new)
        if not new:
            break
        time.sleep(0.5)
    KARIYER.write_text(json.dumps(list(allp.values()), ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")


def kariyer_pool():
    pool = {}
    for x in json.loads(KARIYER.read_text(encoding="utf-8")):
        u = x["url"].lower()
        codes = {c.upper() for c in CODE.findall(x["name"])}
        m = re.search(r"-((?:krcs|cs)-[a-z0-9\-]+)$", u)
        if m:
            codes.add(m.group(1).replace("-", ".").upper())
        for c in codes:
            if x.get("img"):
                pool.setdefault(c, x)
    return pool


def cm_pool():
    pool = {}
    for it in json.loads(CM.read_text(encoding="utf-8"))["items"]:
        c = re.sub(r"^\d+\.", "", it.get("code") or "").upper()
        imgs = it.get("images") or ([it["image"]] if it.get("image") else [])
        if c and imgs:
            pool[c] = {"url": it["url"], "imgs": imgs}
    return pool


STOP = {"karacasan", "bosfor", "csa", "serisi", "seri", "mm", "makinası", "makinesi", "makina"}


def words(name):
    ws = re.findall(r"[a-zçğıöşü]{4,}", (name or "").lower().replace("İ", "i"))
    return {w for w in ws if w not in STOP}


def inoks_pool():
    """scripts/crawl-inoksendustriyel-csa.py ciktisi."""
    pool = {}
    p = ROOT / "scripts/data/inoksendustriyel-csa.json"
    if not p.exists():
        return pool
    for x in json.loads(p.read_text(encoding="utf-8")):
        if not x.get("kod"):
            continue
        imgs = list(dict.fromkeys(([x["og"]] if x.get("og") else []) + (x.get("gorseller") or [])))
        if imgs:
            pool[x["kod"].strip().upper()] = {"url": x["url"], "imgs": imgs}
    return pool


def name_key(name: str) -> str:
    n = (name or "").lower()
    n = re.sub(r"\d+\s*x\s*\d+\s*x\s*\d+\s*mm", "", n)
    n = re.sub(r"\b\d+\s*l\b", "", n)
    n = re.sub(r"\b(lpg|doğalgazlı|dogalgazli)\b", "", n)
    n = re.sub(r"[^a-zçğıöşü0-9 ]+", " ", n)
    return re.sub(r"\s+", " ", n).strip()


def fetch_img(url: str):
    try:
        r = requests.get(url, headers=H, timeout=40)
        if r.status_code != 200 or len(r.content) < 3000:
            return None
        im = Image.open(io.BytesIO(r.content))
        im.load()
        if im.width < MIN_W:
            return None
        if im.mode in ("RGBA", "P", "LA"):
            bg = Image.new("RGB", im.size, (255, 255, 255))
            im = im.convert("RGBA")
            bg.paste(im, mask=im.split()[-1])
            im = bg
        else:
            im = im.convert("RGB")
        if im.width > 1200:
            im = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
        return im
    except Exception as e:  # noqa: BLE001
        print("  indirilemedi", url[:80], str(e)[:60])
        return None


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "dry"
    if mode == "crawl" or not KARIYER.exists():
        crawl_kariyer()
        if mode == "crawl":
            return
    cm = cm_pool()
    kar = kariyer_pool()
    ino = inoks_pool()

    files = []
    for fp in DEPT:
        text = fp.read_text(encoding="utf-8")
        files.append((fp, text, json.loads(text)))

    all_good = {}
    good = {}  # name_key -> (sku, images) resmi/dis kaynak gorselli satirlar
    todo = []
    for fp, text, data in files:
        for r in data:
            if r.get("kaynak_fiyat_listesi") != "csa-katalog-2025":
                continue
            imgs = r.get("images") or []
            if imgs and not all("/csa/pdf/" in i for i in imgs):
                k = name_key(r.get("name"))
                good.setdefault(k, []).append((str(r["sku"]), imgs, str(r.get("olcu_etiket") or "")))
                all_good[str(r["sku"]).upper()] = imgs
            else:
                todo.append((fp, r, "noimg" if not imgs else "pdf"))

    rep = {"inoks": [], "cafemarkt": [], "kariyer": [], "kardes": [], "uretici_kodu": [], "bulunamadi": []}
    other_by_code = {}
    for fp, text, data in files:
        for r in data:
            if r.get("kaynak_fiyat_listesi") == "csa-katalog-2025":
                continue
            imgs = r.get("images") or []
            if not imgs or any("/csa/pdf/" in i for i in imgs):
                continue
            for key in (r.get("sku"), r.get("model")):
                if key:
                    other_by_code.setdefault(re.sub(r"[^A-Z0-9]", "", str(key).upper()), r)
    changed = 0
    touched = set()
    for fp, r, kind in todo:
        sku = str(r["sku"]).upper()
        slug = re.sub(r"[^a-z0-9]+", "-", sku.lower()).strip("-")
        new = None
        src = None
        cands = []  # (kaynak, sayfa, [gorsel url])
        if sku in ino:
            cands.append(("inoks", ino[sku]["url"], ino[sku]["imgs"][:3]))
        if sku in cm:
            cands.append(("cafemarkt", cm[sku]["url"], cm[sku]["imgs"][:3]))
        if sku in kar:
            cands.append(("kariyer", kar[sku]["url"], [re.sub(r"width=\d+", "width=1000", kar[sku]["img"])]))
        if mode == "dry":
            if cands:
                src = (cands[0][0], cands[0][1])
                new = [(u, None) for u in cands[0][2]]
        else:
            best = None
            for name_, page_, urls_ in cands:
                ims = []
                for u in urls_:
                    im = fetch_img(u)
                    if im:
                        ims.append((u, im))
                if ims and (best is None or ims[0][1].width > best[2][0][1].width):
                    best = (name_, page_, ims)
            if best:
                src = (best[0], best[1])
                new = best[2]
        if new:
            paths = []
            if mode == "apply":
                OUT_DIR.mkdir(parents=True, exist_ok=True)
                seen_h = set()
                for n, (u, im) in enumerate(new, 1):
                    h = hashlib.md5(im.tobytes()).hexdigest()
                    if h in seen_h:
                        continue  # ayni gorsel iki kez gelmesin
                    seen_h.add(h)
                    fn = f"{slug}-{n}.jpg"
                    im.save(OUT_DIR / fn, "JPEG", quality=88, optimize=True)
                    paths.append(f"images/catalog/csa/web2/{fn}")
                r["images"] = paths
                r["image"] = paths[0]
            rep[src[0]].append({"sku": sku, "ad": r.get("name"), "kaynak": src[1], "onceki": kind})
            changed += 1
            touched.add(fp)
            continue
        # kardes 1: LPG kodu -> ayni urunun dogalgaz kodu (KRCS.SOGL.1290 -> KRCS.SOG.1290)
        fam = ".".join(sku.split(".")[:2])
        mfam = re.match(r"^(KRCS\.[A-Z0-9]*?)L$", fam)
        sib_sku = sku.replace(fam, mfam.group(1), 1) if mfam else None
        if sib_sku and sib_sku in all_good:
            sib = (sib_sku, all_good[sib_sku], "")
            if mode == "apply":
                r["images"] = list(sib[1])
                r["image"] = sib[1][0]
            rep["kardes"].append({"sku": sku, "ad": r.get("name"), "kardes": sib[0], "tur": "LPG-dogalgaz", "onceki": kind})
            changed += 1
            touched.add(fp)
            continue
        # kardes 1b: KRCS.UKM.12 -> Bosfor UKM.12 (ayni makine, ureticinin kendi kodu); ad benzerligi sart
        msuf = re.match(r"^KRCS\.([A-Z]+)\.(.+)$", sku)
        if msuf:
            other = other_by_code.get(re.sub(r"[^A-Z0-9]", "", msuf.group(1) + msuf.group(2)))
            if other:
                w1 = words(r.get("name"))
                w2 = words(other.get("name"))
                if len(w1 & w2) >= 2:
                    imgs_o = list(other["images"])
                    if mode == "apply":
                        r["images"] = imgs_o
                        r["image"] = imgs_o[0]
                    rep["uretici_kodu"].append({"sku": sku, "ad": r.get("name"), "esdeger": f"{other.get('brand')} {other.get('sku')}", "esdeger_ad": other.get("name"), "onceki": kind})
                    changed += 1
                    touched.add(fp)
                    continue
        # kardes 2: ayni ad kalibi, resmi gorselli
        k = name_key(r.get("name"))
        cand = [c for c in good.get(k, []) if c[0].upper() != sku]
        if cand:
            want = str(r.get("olcu_etiket") or "")
            cand.sort(key=lambda c: (c[2] != want, c[0]))
            sib = cand[0]
            if mode == "apply":
                r["images"] = list(sib[1])
                r["image"] = sib[1][0]
            rep["kardes"].append({"sku": sku, "ad": r.get("name"), "kardes": sib[0], "ayni_olcu": sib[2] == want, "onceki": kind})
            changed += 1
            touched.add(fp)
            continue
        rep["bulunamadi"].append({"sku": sku, "ad": r.get("name"), "onceki": kind})

    print({k: len(v) for k, v in rep.items()}, "toplam", len(todo), "degisen", changed)
    if mode == "dry":
        (ROOT / "scripts/_dry-rapor.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    if mode == "apply":
        for fp, text, data in files:
            if fp not in touched:
                continue
            pretty = text.startswith("[\n") or text.startswith("[\r\n")
            body = json.dumps(data, ensure_ascii=False, indent=2 if pretty else None, separators=None if pretty else (",", ":"))
            if not body.endswith("\n"):
                body += "\n"
            if body != text:
                fp.write_text(body, encoding="utf-8", newline="\n")
                print("wrote", fp.name)
        REPORT.write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
