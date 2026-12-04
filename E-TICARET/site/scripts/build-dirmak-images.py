"""Dirmak gorselleri: resmi site (dirmakmakina.com) + Dirmak General Catalog 2026.pdf
Beyaz zeminli kare JPG -> public/images/catalog/dirmak/<slug>.jpg
Manifest: scripts/data/dirmak-gorsel-manifest.json  (anahtar: web baslik veya 'KATALOG xNNNN')
"""
import io, json, re, ssl, urllib.request
from pathlib import Path

import fitz
from PIL import Image, ImageChops, ImageDraw, ImageOps, ImageStat

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "scripts/data/dirmak-web.json"
OUT = ROOT / "public/images/catalog/dirmak"
MANIFEST = ROOT / "scripts/data/dirmak-gorsel-manifest.json"
CATALOG_PDF = Path(r"C:\D Disk\FİYAT LİSTELERİ\Dirmak General Catalog 2026.pdf")
CATALOG_XREFS = [2598, 2646, 2790, 2780, 2785, 1450, 1431, 1975]
SKIP_TITLES = {"ISM 200-32 SS"}  # resmi sitede 'gorsel yok' yer tutucusu
ctx = ssl.create_default_context()
SIZE = 1000


def slug(s: str) -> str:
    s = s.lower().replace("ı", "i").replace("İ", "i")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def fetch(u: str) -> bytes:
    import time
    r = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"})
    for k in range(4):
        try:
            return urllib.request.urlopen(r, timeout=60, context=ctx).read()
        except Exception:
            if k == 3:
                raise
            time.sleep(2 + k * 2)


def to_rgb_white(im: Image.Image) -> Image.Image:
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, "white")
        bg.paste(im, mask=im.split()[-1])
        return bg
    return im.convert("RGB")


def kill_black_bg(im: Image.Image) -> Image.Image:
    """Seffaf PNG -> JPG donusumunden kalan siyah zemini beyaz yap (kenardan taban)."""
    w, h = im.size
    m = 6
    seeds = [(m, m), (w - 1 - m, m), (m, h - 1 - m), (w - 1 - m, h - 1 - m), (w // 2, m), (w // 2, h - 1 - m)]
    dark = [s for s in seeds if sum(im.getpixel(s)) < 150]
    if len(dark) >= 4:
        for s in dark:
            if sum(im.getpixel(s)) < 150:
                ImageDraw.floodfill(im, s, (255, 255, 255), thresh=80)
        return im.crop((4, 4, w - 4, h - 4))  # kenardaki gri cerceveyi at
    return im


def normalize(im: Image.Image) -> tuple[Image.Image, dict]:
    im = to_rgb_white(im)
    for _ in range(2):  # once beyaz kenar kirp, sonra siyah zemini beyaza cevir, tekrar kirp
        diff = ImageChops.difference(im, Image.new("RGB", im.size, (255, 255, 255))).convert("L").point(lambda v: 255 if v > 14 else 0)
        bbox = diff.getbbox()
        if bbox:
            im = im.crop(bbox)
        im = kill_black_bg(im)
    w, h = im.size
    side = int(max(w, h) * 1.10)
    canvas = Image.new("RGB", (side, side), "white")
    canvas.paste(im, ((side - w) // 2, (side - h) // 2))
    st = ImageStat.Stat(ImageOps.grayscale(im))
    info = {"kaynak_px": [w, h], "ort": round(st.mean[0]), "std": round(st.stddev[0])}
    if side > SIZE:
        canvas = canvas.resize((SIZE, SIZE), Image.LANCZOS)
    return canvas, info


def catalog_image(doc, xref: int) -> Image.Image:
    pix = fitz.Pixmap(doc, xref)
    if pix.n - pix.alpha >= 4:
        pix = fitz.Pixmap(fitz.csRGB, pix)
    return Image.open(io.BytesIO(pix.tobytes("png")))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    web = json.loads(WEB.read_text(encoding="utf-8"))
    man = {}
    for w in web:
        key = w["baslik"].strip()
        if key in man or key in SKIP_TITLES:
            continue
        if w["kategori"] in ("mayalama-kabinleri", "tas-tabanli-firinlar", "donerli-firinlar", "endustriyel-firin") and not re.match(r"(DIRMAK )?(DFM|DLM|DTM)", key, re.I):
            continue
        u = w.get("og_image")
        if not u:
            continue
        try:
            im = Image.open(io.BytesIO(fetch(u)))
        except Exception as e:
            print("HATA", key, u, e)
            continue
        out, info = normalize(im)
        fn = slug(key) + ".jpg"
        out.save(OUT / fn, "JPEG", quality=90, optimize=True)
        man[key] = {"dosya": f"images/catalog/dirmak/{fn}", "url": u, **info}
    doc = fitz.open(str(CATALOG_PDF))
    for xr in CATALOG_XREFS:
        im = catalog_image(doc, xr)
        out, info = normalize(im)
        key = f"KATALOG x{xr}"
        fn = f"katalog-x{xr}.jpg"
        out.save(OUT / fn, "JPEG", quality=90, optimize=True)
        man[key] = {"dosya": f"images/catalog/dirmak/{fn}", "url": "Dirmak General Catalog 2026.pdf", **info}
    MANIFEST.write_text(json.dumps(man, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(len(man), "gorsel")


if __name__ == "__main__":
    main()
