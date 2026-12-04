"""dirmakmakina.com resmi sitesi: urun karti + detay sayfasi (gorsel, aciklama) -> scripts/data/dirmak-web.json"""
import json, re, ssl, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "scripts/data/dirmak-web.json"
BASE = "https://www.dirmakmakina.com"
ctx = ssl.create_default_context()
CATS = ["planet-mikser", "spiral-mikser", "hamuryogurma", "ekmek-dilimleme-makinesi", "hamur-acma-makinesi", "kestart",
        "konik-yuvarlama", "konveksiyonlu-firinlar", "lokma-dokme-makinalari", "tulumba-makinasi", "hamur-bolme-makinesi",
        "endustriyel-firin", "tas-tabanli-firinlar", "donerli-firinlar", "hamursekillendirme", "mayalama-kabinleri",
        "dirmak-konveksiyonlu-firinlar", "daub-dr-yariotomatik-hamur-bolme-yuvarlama"]


def get(u):
    r = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"})
    return urllib.request.urlopen(r, timeout=40, context=ctx).read().decode("utf-8", "ignore")


def main():
    cards = {}
    for c in CATS:
        try:
            t = get(f"{BASE}/{c}")
        except Exception as e:
            print(c, "ERR", e)
            continue
        for m in re.finditer(r'<a href="(/[^"]+)" title="([^"]+)">\s*<figure[^>]*>.*?data-src="([^"]+)"', t, re.S):
            href, title, img = m.groups()
            if href.count("/") < 2:
                continue
            cards[href] = {"url": BASE + href, "baslik": title.strip(), "kart_gorsel": BASE + img, "kategori": c}
        print(c, len(cards))
    for href, c in cards.items():
        try:
            t = get(c["url"])
        except Exception as e:
            c["hata"] = str(e)
            continue
        imgs = re.findall(r'["\'(](/uploads/products/[^"\')\s]+\.(?:png|jpg|jpeg|webp))', t, re.I)
        c["gorseller"] = [BASE + i for i in dict.fromkeys(imgs)]
        og = re.search(r'property="og:image" content="([^"]+)"', t)
        if og:
            c["og_image"] = og.group(1)
        d = re.search(r'name="description" content="([^"]*)"', t)
        c["aciklama"] = d.group(1) if d else ""
    OUT.write_text(json.dumps(list(cards.values()), ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(len(cards))


if __name__ == "__main__":
    main()
