# -*- coding: utf-8 -*-
"""Robot Coupe fiyatlarini YUKSEL ITHAL-2025.pdf ile dogrular (salt okunur).

PDF'ten (ref, tasarim adi, liste EUR) satirlari konuma gore cozulur; sitedeki 60
Robot Coupe urunu ile ref/fiyat/ad ve formul (liste*0.55*1.10*kur*1.20) kontrol edilir.
"""
from __future__ import annotations

import glob
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parent.parent
PDF = r"C:\D Disk\FİYAT LİSTELERİ\YÜKSEL İTHAL - 2025.pdf"
OUT = ROOT / "scripts/data/robot-coupe-audit.json"
PRICE = re.compile(r"^(\d{1,3}(?:\.\d{3})*|\d+),(\d)\s*€$")
KDV = Decimal("1.20")
PAY = Decimal("0.55")
KAR = Decimal("1.10")


def norm(s: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(s or "").upper().replace("İ", "I"))


def parse_price(t: str):
    m = PRICE.match(t.strip())
    if not m:
        return None
    return Decimal(m.group(1).replace(".", "") + "." + m.group(2))


def pdf_index():
    doc = fitz.open(PDF)
    idx = defaultdict(list)
    blank = []
    for pno in range(len(doc)):
        page = doc[pno]
        d = page.get_text("dict")
        lines = []
        for b in d["blocks"]:
            for ln in b.get("lines", []):
                t = "".join(s["text"] for s in ln["spans"]).strip()
                if t:
                    x0, y0, x1, y1 = ln["bbox"]
                    lines.append((x0, (y0 + y1) / 2, x1, t))
        if not lines:
            blank.append(pno + 1)
            continue
        mid = page.rect.width / 2
        for x0, yc, x1, t in lines:
            p = parse_price(t)
            if p is None:
                continue
            half = x0 < mid
            same = [l for l in lines if abs(l[1] - yc) < 4 and (l[0] < mid) == half and l[0] < x0 - 1]
            if not same:
                continue
            same.sort(key=lambda l: l[0])
            ref = same[0][3]
            des = " ".join(l[3] for l in same[1:])
            idx[norm(ref)].append({"ref": ref, "des": des, "liste": p, "page": pno + 1})
    return idx, blank


def fetch_kur() -> Decimal:
    raw = urllib.request.urlopen("https://www.tcmb.gov.tr/kurlar/today.xml", timeout=30).read()
    for c in ET.fromstring(raw).findall("Currency"):
        if c.get("Kod") == "EUR":
            return Decimal(c.find("BanknoteSelling").text)
    raise SystemExit("kur yok")


def lira(d: Decimal) -> int:
    return int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def main() -> None:
    idx, blank = pdf_index()
    print(f"PDF: {sum(len(v) for v in idx.values())} fiyatli satir, metinsiz sayfa: {blank[:20]}{'...' if len(blank)>20 else ''} ({len(blank)})")
    kur = fetch_kur()
    print("TCMB bugun EUR efektif satis:", kur)

    rows = []
    for fp in sorted(glob.glob(str(ROOT / "public/data/dept/*.json"))):
        for r in json.load(open(fp, encoding="utf-8")):
            n = (r.get("name") or "").lower()
            if ("robot" in n and "coupe" in n) or "robot-coupe" in r["id"]:
                r["_dept"] = Path(fp).stem
                rows.append(r)

    res = []
    cnt = Counter()
    for r in rows:
        ref = r.get("yuksel_ref")
        hits = idx.get(norm(ref), [])
        site_liste = r.get("liste_fiyati_eur")
        rec = {"id": r["id"], "dept": r["_dept"], "sku": r.get("sku"), "ref": ref, "name": r.get("name"),
               "site_liste": site_liste, "fiyat_tl": r.get("fiyat_tl"), "site_net_tl": r.get("fiyat_tl_net"),
               "site_net_eur": r.get("satis_eur_net") or r.get("satis_eur_indirimli"), "pdf": hits}
        if not hits:
            rec["durum"] = "PDF'de ref yok"
        else:
            lists = {h["liste"] for h in hits}
            pdf_l = hits[0]["liste"]
            rec["pdf_liste"] = float(pdf_l)
            if len(lists) > 1:
                rec["durum"] = "PDF'de birden fazla farkli fiyat"
            elif site_liste is None or abs(Decimal(str(site_liste)) - pdf_l) > Decimal("0.05"):
                rec["durum"] = "LISTE FARKLI"
            else:
                rec["durum"] = "liste dogru"
            net = (pdf_l * PAY * KAR).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            rec["beklenen_net_eur"] = float(net)
            rec["beklenen_tl_bugunku_kur"] = lira(Decimal(lira(net * kur)) * KDV)
            if rec["site_net_eur"] and rec["site_net_tl"]:
                rec["site_ima_kur"] = round(rec["site_net_tl"] / rec["site_net_eur"], 4)
        cnt[rec["durum"]] += 1
        res.append(rec)

    print(dict(cnt))
    kurs = Counter(r.get("site_ima_kur") for r in res if r.get("site_ima_kur"))
    print("sitenin ima ettigi kurlar:", kurs.most_common(5))
    bad = [r for r in res if r["durum"] != "liste dogru"]
    for r in bad[:25]:
        print(f"  [{r['durum']}] {r['sku']} ref={r['ref']} site={r['site_liste']} pdf={r.get('pdf_liste')} | {r['name'][:60]} | pdf:{(r['pdf'][0]['des'][:40] if r['pdf'] else '')}")
    OUT.write_text(json.dumps({"kur": str(kur), "sonuc": res}, ensure_ascii=False, indent=1, default=str) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
