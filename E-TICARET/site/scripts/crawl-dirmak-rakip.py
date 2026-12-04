"""Dirmak urunlerini satan rakip sitelerden fiyat toplar (sitemap -> PDP -> JSON-LD/meta fiyat).
Cikti: scripts/data/dirmak-rakip-fiyat.json"""
import gzip, json, re, sys, time, html
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36"}
SITES = {
    "cafemarkt": "https://www.cafemarkt.com",
    "dinamikmarket": "https://www.dinamikmarket.com",
    "mutbaka": "https://mutbaka.com",
    "mutfak10": "https://www.mutfak10.com",
    "mutfak35": "https://www.mutfak35.com",
    "promutfakta": "https://www.promutfakta.com",
    "gastropro": "https://gastropromutfak.com",
}


def get(u, tries=2):
    for _ in range(tries):
        try:
            r = urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30)
            b = r.read()
            if b[:2] == b"\x1f\x8b": b = gzip.decompress(b)
            return b.decode("utf-8", "replace")
        except Exception:
            time.sleep(1)
    return None


def sitemap_urls(root, limit=60):
    seen, out, queue = set(), [], [root + "/sitemap.xml", root + "/sitemap_index.xml"]
    while queue and len(seen) < limit:
        u = queue.pop(0)
        if u in seen: continue
        seen.add(u)
        t = get(u)
        if not t: continue
        for loc in re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", t):
            loc = html.unescape(loc)
            if re.search(r"\.xml(\.gz)?(\?|$)", loc) or "sitemap" in loc.lower().split("/")[-1]:
                queue.append(loc)
            else:
                out.append(loc)
    return out


def dinamik_urls():
    base = "https://www.dinamikmarket.com"
    found = []
    for pg in range(1, 40):
        t = get(f"{base}/Category/GetSearchProducts?catId=0&brandId=0&searchKey=dirmak&page={pg}")
        if not t: break
        new = [base + x for x in dict.fromkeys(re.findall(r"/Urun/[^\"'\s<]+", t)) if "dirmak" in x.lower() and base + x not in found]
        if not new: break
        found += new
    return found


def price_of(t):
    m = re.search(r'"price"\s*:\s*\{\s*"amount"\s*:\s*([\d\.]+)', t)
    if m: return float(m.group(1))
    m = re.search(r"Satış fiyatı\s*([\d\.]+,\d\d)", t)
    if m: return float(m.group(1).replace(".", "").replace(",", "."))
    for m in re.finditer(r'"price"\s*:\s*"?([\d\.,]+)"?', t):
        v = m.group(1)
        try:
            f = float(v.replace(",", "")) if re.match(r"^\d+(,\d{3})*(\.\d+)?$", v) else float(v.replace(".", "").replace(",", "."))
        except ValueError:
            continue
        if f > 500: return f
    m = re.search(r'product:price:amount["\']?\s+content=["\']([\d\.,]+)', t) or re.search(r'content=["\']([\d\.,]+)["\']\s+property=["\']product:price:amount', t)
    if m:
        v = m.group(1)
        return float(v.replace(".", "").replace(",", ".")) if "," in v else float(v)
    return None


def pdp(u):
    t = get(u)
    if not t: return {"url": u, "err": True}
    ti = re.search(r"<title>([^<]*)</title>", t)
    h1 = re.search(r"<h1[^>]*>(.*?)</h1>", t, re.S)
    sku = re.search(r'"sku"\s*:\s*"([^"]+)"', t)
    return {"url": u, "title": html.unescape(re.sub(r"<[^>]+>", "", (h1.group(1) if h1 else (ti.group(1) if ti else "")))).strip(),
            "sku": sku.group(1) if sku else "", "price": price_of(t),
            "kdv_haric": bool(re.search(r"kdv\s*hari[cç]", t[:0], re.I))}


if __name__ == "__main__":
    out_f = ROOT / "scripts/data/dirmak-rakip-fiyat.json"
    res = json.loads(out_f.read_text(encoding="utf-8")) if out_f.exists() and len(sys.argv) > 1 else {}
    only = sys.argv[1:]
    for name, root in SITES.items():
        if only and name not in only: continue
        urls = dinamik_urls() if name == "dinamikmarket" else [u for u in sitemap_urls(root) if "dirmak" in u.lower()]
        print(name, "dirmak url:", len(urls), flush=True)
        with ThreadPoolExecutor(6) as ex:
            res[name] = list(ex.map(pdp, urls))
    (ROOT / "scripts/data/dirmak-rakip-fiyat.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
    for k, v in res.items(): print(k, len(v), sum(1 for x in v if x.get("price")))
