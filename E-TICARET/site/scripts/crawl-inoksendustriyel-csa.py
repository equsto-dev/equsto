"""inoksendustriyel.com (IdeaSoft) CSA/Karacasan urunlerini tara: stok kodu, EUR/TL fiyat, gorseller.
Cikti: scripts/data/inoksendustriyel-csa.json  (rakip fiyat ve gorsel arastirmasi icin)
"""
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "scripts/data/inoksendustriyel-csa.json"
H = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36", "Accept-Language": "tr"}
BASE = "https://www.inoksendustriyel.com"


def urls():
    idx = requests.get(f"{BASE}/sitemap.xml", headers=H, timeout=30).text
    out = []
    for u in re.findall(r"<loc>([^<]+)</loc>", idx):
        if "sitemap_product" in u:
            out += re.findall(r"<loc>([^<]+)</loc>", requests.get(u, headers=H, timeout=60).text)
    return [u for u in out if re.search(r"krcs|/csa-|karacasan", u, re.I)]


def num(s):
    s = s.replace(".", "").replace(",", ".")
    return float(s)


def parse(u):
    for _ in range(3):
        try:
            r = requests.get(u, headers=H, timeout=40)
            if r.status_code != 200:
                continue
            t = r.text
            s = BeautifulSoup(t, "html.parser")
            text = s.get_text("\n", strip=True)
            m = re.search(r"Stok Kodu\s*\n\s*([^\n]+)", text)
            eur = re.search(r"([\d\.,]+)\s*EUR\s*\+\s*KDV", text)
            tl = re.search(r"([\d\.,]+)\s*TL\s*\+\s*KDV", text)
            title = (s.select_one("h1") or s.select_one("title")).get_text(" ", strip=True)
            og = [x.get("content") for x in s.select("meta[property='og:image']")]
            imgs = list(dict.fromkeys(re.findall(r"https://[^\"' ]+/myassets/products/\d+/[^\"' ?]+\.(?:jpg|jpeg|png|webp)", t)))
            return {
                "url": u,
                "kod": (m.group(1).strip() if m else None),
                "ad": title,
                "eur_kdvsiz": num(eur.group(1)) if eur else None,
                "tl_kdvsiz": num(tl.group(1)) if tl else None,
                "og": og[0] if og else None,
                "gorseller": imgs,
            }
        except Exception as e:  # noqa: BLE001
            err = str(e)[:60]
    return {"url": u, "hata": err}


def main():
    ul = urls()
    print("urun url", len(ul))
    with ThreadPoolExecutor(8) as ex:
        res = list(ex.map(parse, ul))
    ok = [r for r in res if r.get("kod")]
    print("kodlu", len(ok), "hata", len([r for r in res if r.get("hata")]))
    OUT.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
