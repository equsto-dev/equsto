"""Dirmak Fiyat Listesi 2026 V2 -> site (public/data/dept/*.json)
Satis = liste EUR x 0.40 (%60 iskonto) x 1.10 (%10 kar), TL = TCMB efektif satis EUR, + %20 KDV.
Gorsel: resmi site / Dirmak General Catalog 2026 (build-dirmak-images.py). Listede olmayan satirlar 'Teklif iste'.
Kullanim: python scripts/apply-dirmak-katalog.py [dry|apply]
"""
import importlib.util
import json
import re
import sys
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEPT = ROOT / "public/data/dept"
PDF_JSON = ROOT / "scripts/data/dirmak-fiyat-2026.json"
WEB_JSON = ROOT / "scripts/data/dirmak-web.json"
MAN_JSON = ROOT / "scripts/data/dirmak-gorsel-manifest.json"
REPORT = ROOT / "scripts/data/dirmak-sync-rapor.json"

spec = importlib.util.spec_from_file_location("apply_csa", ROOT / "scripts/apply-csa-katalog.py")
apply_csa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(apply_csa)  # type: ignore
fetch_kur = apply_csa.fetch_kur
fmt_try = apply_csa.fmt_try

ISKONTO = 60
DISC = Decimal("0.40")
KAR = Decimal("1.10")
KDV = Decimal("1.20")
KAYNAK = "dirmak-fiyat-2026-v2"


def nk(s) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(s).upper().replace("İ", "I"))


def money(d: Decimal) -> Decimal:
    return d.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def lira(d: Decimal) -> int:
    return int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def sku_of(kod: str) -> str:
    s = kod.upper().replace("+", " PLUS")
    s = re.sub(r"[\s\-]+", ".", s.strip())
    s = s.replace("YEDEK.KAZAN", "KAZAN")
    return s


# PDF kodu -> gorsel anahtari (manifest). None = gorsel yok.
IMG_ALIAS = {
    "ISM 10-32 CR": "ISM 10-VE CR",
    "ISM 20": "ISM 20 ECO", "ISM 30": "ISM 20 ECO", "ISM 40": "ISM 20 ECO", "ISM 50": "ISM 20 ECO",
    "ISM 60-32S CR": "ISM 75-32S CR",
    "ISM 350 MMX": "KATALOG x1450",
    "ISM 1600": "KATALOG x1431", "ISM 200-32S SL": "KATALOG x1431",
    "IEK 430 A": "IEK 430 A SELFSERVIS", "IEK 500 BB": "KATALOG x1975", "IEKS": None,
    "DHM50050": "DHM 50", "DHM50075": "DHM 50", "DHM50100": "DHM 50", "DHM61100": "DHM 50",
    "DHM50050 CR": "DHM 50 CR", "DHM50075 CR": "DHM 50 CR", "DHM50100 CR": "DHM 50 CR",
    "DHM52075": "DHM 60", "DHM52100": "DHM 60", "DHM52120": "DHM 60",
    "DHM62100": "DHM 60", "DHM62120": "DHM 60", "DHM62140": "DHM 60",
    "DHM52075 CR": "DHM 60 CR", "DHM52100 CR": "DHM 60 CR", "DHM52120 CR": "DHM 60 CR",
    "DHM62100 CR": "DHM 60 CR", "DHM62120 CR": "DHM 60 CR", "DHM62140 CR": "DHM 60 CR",
    "DHM60100 CR": "DHM 60 CR", "DHM60120 CR": "DHM 60 CR", "DHM60140 CR": "DHM 60 CR",
    "DLM": "KATALOG x2598", "DTM": "KATALOG x2646",
    "DFM 1": "KATALOG x2790", "DFM 2": "KATALOG x2780", "DFM 3": "KATALOG x2785", "DFM H": None,
    "DKT 50 - DP": "DKT 50", "DHY 300": "DHY 200",
    "DFM 02M": "DIRMAK DFM 02M", "DFM 04M": "DIRMAK DFM 04M", "DFM 06M": None, "DFM 10M": "DIRMAK DFM 10M",
    "DFM 02": "DIRMAK DFM 02E", "DFM 04": "DIRMAK DFM 04E", "DFM 06": "DIRMAK DFM 06E", "DFM 10": "DIRMAK DFM 10E",
    "ISM 350 MMX YEDEK KAZAN": None,
}
# Listede olmayan (Teklif iste) satirlar icin gorsel duzeltmeleri: sku -> manifest anahtari
SITE_ONLY_IMG = {
    "DHM.50": "DHM 50", "DHM.60": "DHM 60", "DHM.60.CR": "DHM 60 CR",
    "ISM.30.32": "ISM 25-32", "ISM.30.VE": "ISM 25-VE", "ISM.30.32.CR": "ISM 25-32 CR", "ISM.30.VE.CR": "ISM 25-VE CR",
    "ISM.60.32": "ISM 60-32", "ISM.60.32.CR": "ISM 75-32 CR",
    "ISM.250.32S.XCR": "ISM 250-32S CR", "ISM.350.32S.XCR": "ISM 350-32S CR",
}


def kapasite_litre(it: dict) -> int | None:
    kod = it["kod"]
    if kod in ("ISM 1600", "ISM 200-32S SL", "ISM 350 MMX YEDEK KAZAN", "IEKS") or not re.match(r"(IBT|ISM|PET)", kod):
        return None
    m = re.match(r"^(\d+)", it.get("kapasite") or "")
    if re.match(r"ISM (20|30|40|50)$", kod):
        return int(kod.split()[1])
    return int(m.group(1)) if m else None


def parse_volt(desc: str) -> tuple[str | None, str]:
    m = re.search(r"(\d{3})\s*V\s*/\s*(\d)\s*P\s*/\s*([\d\-]+)\s*Hz", desc)
    if not m:
        return None, desc
    rest = (desc[:m.start()] + desc[m.end():]).strip(" ,")
    return f"{m.group(1)} V / {'3 Faz' if m.group(2) == '3' else 'Tek Faz'} / {m.group(3)} Hz", rest


def feature_parts(rest: str) -> list[str]:
    rest = rest.replace("Maxs.", "Maks.").replace(",,", ",")
    parts = [re.sub(r"\s+", " ", p).strip() for p in rest.split(",")]
    return [p for p in parts if p]


def build_row_text(it: dict) -> dict:
    kod = it["kod"]
    desc = it["aciklama"]
    if kod == "IEK 430 S":
        desc = desc.replace("30 mm", "430 mm")
    volt, rest = parse_volt(desc)
    parts = feature_parts(rest)
    L = kapasite_litre(it)
    paslanmaz = any("Paslanmaz" in p for p in parts)
    gövde_parts = [p for p in parts if "Gövde" in p and "Paslanmaz" in p]
    other = [p for p in parts if p not in gövde_parts]
    fam = re.match(r"[A-Z]+", kod).group(0)
    other = [p for p in other if p not in ("Kaldır Devirli", "Mobil Mikser", "Pişirme Ünitesi")]
    volt_short = (volt.split(" / ")[0] if volt else "")
    name_parts: list[str] = []
    lines: list[str] = []

    if fam == "IBT":
        noun = "Paslanmaz Planet Mikser" if paslanmaz else "Planet Mikser"
    elif fam == "ISM":
        if kod.startswith("ISM 350 MMX YEDEK"):
            noun = "ISM 350 MMX Mobil Mikser Yedek Kazanı"; other = []; volt = None; volt_short = ""
        elif re.match(r"ISM (20|30|40|50)$", kod):
            noun = "Spiral Mikser (Eco)"
        elif kod.endswith(" P") or kod.endswith(" P CR"):
            noun = "Tezgah Altı Spiral Mikser"
        elif "MMX" in kod:
            noun = "Mobil Spiral Mikser"
        elif kod in ("ISM 1600", "ISM 200-32S SL"):
            noun = "Kaldır Devirli Spiral Mikser"
        else:
            noun = "Paslanmaz Spiral Mikser" if paslanmaz else "Spiral Mikser"
    elif fam == "PET":
        noun = "Çatal Tip Paslanmaz Hamur Yoğurma Makinesi" if paslanmaz else "Çatal Tip Hamur Yoğurma Makinesi"
    elif fam in ("IEK", "IEKS"):
        if fam == "IEKS":
            noun = "Ekmek Dilimleme Makinesi Standı"; other = []
        elif kod.endswith(" T"):
            noun = "Setüstü Ekmek Dilimleme Makinesi"
        elif kod.endswith(" S"):
            noun = "Ayaklı Ekmek Dilimleme Makinesi"
        elif kod.endswith(" A"):
            noun = "Self Servis Ekmek Dilimleme Makinesi"
        else:
            noun = "Bantlı Ekmek Dilimleme Makinesi"
        wm = re.search(r"Ekmek Genişliği,? ?(\d+) mm", rest.replace("Maxs.", "Maks."))
        other = [f"Ekmek Genişliği {wm.group(1)} mm"] if wm else []
    elif fam == "DHM":
        konum = "Setüstü" if it["sayfa"] == 14 else "Ayaklı"
        noun = f"{konum} Hamur Açma Makinesi"
        bw = re.search(r"Bant Genişliği (\d+) mm", rest)
        bl = re.search(r"Bant Uzunluğu (\d+)\s*mm", rest)
        body = "Paslanmaz Gövde" if paslanmaz else "Boyalı Gövde"
        other = [body]
        if bw:
            other.append(f"{int(bw.group(1))//10} cm Bant Genişliği")
        if bl:
            other.append(f"{int(bl.group(1))//10} cm Bant Uzunluğu")
        if "Hız Kontrollü" in rest:
            other.append("Hız Kontrollü")
        gövde_parts = []
    elif fam == "DKT":
        noun = "Volumetrik Hamur Kesme Makinesi (Kestart)"
        rng = re.search(r"(\d+)\s*-\s*(\d+)", rest)
        other = (["Çift Pistonlu"] if "Çift Pistonlu" in rest else [])
        if rng:
            other.append(f"Kesme Aralığı {rng.group(1)}-{rng.group(2)} g")
    elif fam == "DHY":
        noun = "Konik Hamur Yuvarlama Makinesi"
        rng = re.search(r"(\d+)\s*-\s*(\d+)", rest)
        other = [f"Yuvarlama Aralığı {rng.group(1)}-{rng.group(2)} g"] if rng else []
    elif kod == "DLM":
        noun = "Lokma Tatlısı Makinesi"; other = []
    elif kod == "DTM":
        noun = "Tulumba Makinesi"; other = []
    elif kod in ("DFM 1", "DFM 2", "DFM 3"):
        noun = "Lokma-Tulumba Pişirme Ünitesi"
        other = [p for p in other if "Çap" not in p] + ["Elektrikli", "Ø 600 mm"]
    elif kod == "DFM H":
        noun = "Lokma ve Tulumba Makineleri İçin Taşıma Aparatı"; other = []
    elif fam == "DFM":
        noun = ("Manuel" if kod.endswith("M") else "Dijital") + " Elektrikli Konveksiyonlu Pastane Fırını"
        other = []
        volt = None; volt_short = ""
    else:
        noun = "Makine"

    if fam == "DFM" and kod not in ("DFM 1", "DFM 2", "DFM 3", "DFM H"):
        pass
    kod_ad = kod.replace(" - ", "-")
    name = f"Dirmak {kod_ad} {noun}" if not noun.startswith("ISM 350 MMX") else f"Dirmak {noun}"
    extra: list[str] = []
    if L:
        extra.append(f"{L} L")
    extra += other
    if volt_short and kod not in ("DFM H",):
        extra.append(volt_short)
    if extra:
        name += ", " + ", ".join(extra)

    tek = [f"Ürün kodu: {sku_of(kod)}"]
    if L:
        tek.append(f"Kazan hacmi: {L} litre")
    for p in other:
        tek.append(p if ":" in p else p)
    if gövde_parts and not (fam == "DHM"):
        tek.append("Gövde: Paslanmaz çelik")
    if volt:
        tek.append(f"Elektrik: {volt}")
    if it.get("olcu"):
        a, b, c = it["olcu"]
        tek.append(f"Ölçüler (G×D×Y): {a}×{b}×{c} mm")
    if it.get("agirlik"):
        tek.append(f"Ağırlık: {it['agirlik']} kg")
    return {"name": name, "teknik": tek}


FAMILY_DESC = {
    "IBT": "Dirmak IBT serisi planet mikser: yağ banyolu planet karıştırma sistemi, kazan kilitleme sistemi ve kullanıcı profiline uyarlanmış kontrol (dijital, analog veya dokunmatik ekran). Gövde elektrostatik boyalı karbon çelik ya da AISI 304 paslanmaz çelik; kazan ve aparatlar paslanmaz çeliktir. Krema, kek hamuru, pasta ve çırpma işleri için.",
    "ISM": "Dirmak ISM serisi spiral mikser: orta ve yüksek yoğunluklu hamurlar için güçlü, verimli ve dayanıklı yapı. Paslanmaz çelik kazan ve spiral kol, emniyet kapağı; AB güvenlik direktiflerine uygun, CE onaylı.",
    "PET": "Dirmak PET serisi çatal tip hamur yoğurma makinesi: hamuru ısıtmadan nazikçe yoğurur; zanaat ekmeği ve yüksek hidrasyonlu hamurlar için. Paslanmaz çelik kazan, emniyet kapağı; CE onaylı.",
    "IEK": "Dirmak IEK serisi ekmek dilimleme makinesi: pastane, restoran, fırın ve süpermarketler için düzgün ve hızlı dilimleme.",
    "IEKS": "Dirmak IEK serisi setüstü ekmek dilimleme makineleri için stand.",
    "DHM": "Dirmak DHM serisi hamur açma makinesi: sert krom kaplama pürüzsüz merdaneler, konveyör bant sistemi, koruyucu kapaklar ve ayarlanabilir hamur kalınlığı (0,8–20 mm). CE onaylı.",
    "DKT": "Dirmak DKT serisi volumetrik hamur kesme ve tartma (kestart) makinesi: ayarlanabilir gramaj aralığı ile hamura zarar vermeden hassas bölme. Paslanmaz çelik gövde.",
    "DHY": "Dirmak DHY serisi konik hamur yuvarlama makinesi: bölünmüş hamurları homojen ve düzgün yuvarlar. Paslanmaz çelik gövde.",
    "DLM": "Dirmak DLM lokma tatlısı makinesi: lokma hamurunu düzgün porsiyonlarla pişirme ünitesine döker.",
    "DTM": "Dirmak DTM tulumba (churros) makinesi: tulumba hamurunu düzgün biçimde pişirme ünitesine döker.",
    "DFM": "Dirmak DFM serisi elektrikli konveksiyonlu pastane fırını: pastane ve fırın ürünlerinde homojen ısı dağılımı ile eşit pişirme.",
}


def family_desc(kod: str) -> str:
    if kod.startswith("DFM H"):
        return "Dirmak lokma ve tulumba makineleri için taşıma aparatı."
    if kod.startswith("DFM ") and kod[4:5].isdigit() and kod.split()[1] in ("1", "2", "3"):
        return "Dirmak DFM lokma-tulumba pişirme ünitesi (elektrikli, Ø 600 mm pişirme haznesi): DLM ve DTM dökme makineleriyle birlikte kullanılır."
    if "YEDEK KAZAN" in kod:
        return "Dirmak ISM 350 MMX mobil mikser için yedek kazan."
    fam = re.match(r"[A-Z]+", kod).group(0)
    return FAMILY_DESC.get(fam, "")


KAR_MIN, KAR_MAX, KAR_VARSAYILAN = 10, 20, 12
_RAKIP = None


def kar_oran(sku: str) -> int:
    """Kar % = en ucuz rakip carpaninin %1 altinda, [10, 20] araliginda; rakip verisi yoksa 12.
    Rakip verisi: compare-dirmak-rakip.py -> scripts/data/dirmak-rakip-karsilastirma.json"""
    global _RAKIP
    if _RAKIP is None:
        p = ROOT / "scripts" / "data" / "dirmak-rakip-karsilastirma.json"
        _RAKIP = {nk(x["sku"]): x["carpan"] for x in json.loads(p.read_text(encoding="utf-8"))} if p.exists() else {}
    c = _RAKIP.get(nk(sku)) or {}
    if not c:
        return KAR_VARSAYILAN
    return max(KAR_MIN, min(KAR_MAX, int((min(c.values()) * 0.99 - 1) * 100)))


def price_fields(row: dict, liste: float, kur: Decimal) -> int:
    kar = kar_oran(row.get("sku", ""))
    satis = money(Decimal(str(liste)) * DISC * (Decimal(100 + kar) / Decimal(100)))
    net = lira(satis * kur)
    fiyat = lira(Decimal(net) * KDV)
    row["liste_fiyati_eur"] = float(liste)
    row["satis_fiyati_eur"] = float(satis)
    row["satis_eur_indirimli"] = float(satis)
    row["iskonto_oran"] = ISKONTO
    row["equsto_kar_oran"] = kar
    row["kur_eur_try"] = float(kur)
    row["kdv_oran"] = 20
    row["fiyat_tl_net"] = net
    row["fiyat_tl"] = fiyat
    row["price"] = f"{fmt_try(fiyat)} KDV dahil"
    row["para_birimi"] = "EUR"
    row["fiyat_kaynak"] = KAYNAK
    row["kaynak_fiyat_listesi"] = KAYNAK
    row["fiyat_bekleniyor"] = False
    return fiyat


def teklif_fields(row: dict) -> None:
    for k in ("liste_fiyati_eur", "satis_fiyati_eur", "satis_eur_indirimli", "iskonto_oran", "equsto_kar_oran", "kur_eur_try",
              "kdv_oran", "fiyat_tl_net", "para_birimi", "fiyat_havale_tl", "havale_iskonto_oran", "alis_fiyati_eur"):
        row.pop(k, None)
    row["fiyat_tl"] = None
    row["price"] = "Teklif iste"
    row["fiyat_bekleniyor"] = True
    row["fiyat_kaynak"] = None
    row["kaynak_fiyat_listesi"] = None


def specs_text(row: dict) -> str:
    lines = [row["name"], ""]
    body = row.get("teknik_ozellikler") or []
    if row.get("description"):
        lines += [str(row["description"]), ""]
    lines += list(body)
    return "\n".join(lines).strip()


def set_images(row: dict, man: dict, key: str | None) -> bool:
    if key and key not in man:
        want = nk(re.sub(r"^DIRMAK\s+", "", key, flags=re.I))
        for mk in man:
            if not mk.startswith("KATALOG") and nk(re.sub(r"^DIRMAK\s+", "", mk, flags=re.I)) == want:
                key = mk
                break
    if key and key in man:
        f = man[key]["dosya"]
        row["images"] = [f]
        row["image"] = f
        return True
    return False


def main(mode: str) -> None:
    pdf = json.loads(PDF_JSON.read_text(encoding="utf-8"))["urunler"]
    web = json.loads(WEB_JSON.read_text(encoding="utf-8"))
    man = json.loads(MAN_JSON.read_text(encoding="utf-8"))
    webdesc = {}
    for w in web:
        webdesc.setdefault(nk(re.sub(r"^DIRMAK\s+", "", w["baslik"], flags=re.I)), w.get("aciklama") or "")
    kur, tarih = fetch_kur()
    print("kur", kur, tarih)

    files = []
    for fp in sorted(DEPT.glob("*.json")):
        if "_items" in fp.name:
            continue
        text = fp.read_text(encoding="utf-8")
        data = json.loads(text)
        if isinstance(data, list):
            files.append((fp, text, data))
    by_dept = {fp.stem: data for fp, _, data in files}
    existing = {}
    for fp, _, data in files:
        for r in data:
            if isinstance(r, dict) and r.get("brand") == "Dirmak":
                existing[nk(r["sku"])] = r

    updated, added, noimg, teklif, report_items = [], [], [], [], []
    seen = set()
    for it in pdf:
        key = nk(sku_of(it["kod"]))
        seen.add(key)
        txt = build_row_text(it)
        img_key = IMG_ALIAS[it["kod"]] if it["kod"] in IMG_ALIAS else it["kod"]
        row = existing.get(key)
        is_new = row is None
        if is_new:
            sku = sku_of(it["kod"])
            is_oven = it["kod"].startswith("DFM 0")
            dept = "pisirme" if is_oven else "hazirlik"
            row = {
                "category": "konveksiyonlu-firin" if is_oven else "hazirlik",
                "brand": "Dirmak",
                "name": txt["name"],
                "sku": sku, "model": sku,
                "oem_brand": "Dirmak",
                "dept": dept,
                "id": "dirmak__" + re.sub(r"[^a-z0-9]+", "-", sku.lower()).strip("-"),
                "equsto_kod": f"EQ-DIRMAK.{sku}",
                "marka_kodu": "DIRMAK",
                "marka_urun_kodu": sku,
            }
            if not is_oven:
                row.update({"urun_kategori": "Hazırlık", "urun_alt_kategori": "Hazırlık", "alt_kategori_1": "hazirlik",
                            "alt_kategori_2": "Hazırlık", "kategori_yolu": ["Hazırlık", "hazirlik"]})
        row["name"] = txt["name"]
        row["teknik_ozellikler"] = txt["teknik"]
        d_exact = webdesc.get(nk(it["kod"])) or ""
        if d_exact and not d_exact.upper().replace(" ", "").startswith(it["kod"].upper().replace(" ", "")[:6]):
            d_exact = ""  # modele ozel olmayan genel SEO metinlerini alma
        desc = d_exact or family_desc(it["kod"])
        row["description"] = desc
        row["aciklama"] = desc
        if it.get("olcu"):
            a, b, c = it["olcu"]
            row["olculer"] = {"genislik_mm": a, "derinlik_mm": b, "yukseklik_mm": c}
            row["olcu_etiket"] = f"{a}×{b}×{c} mm"
        for k in ("fiyat_havale_tl", "havale_iskonto_oran", "alis_fiyati_eur"):
            row.pop(k, None)
        price_fields(row, it["eur"], kur)
        has_img = set_images(row, man, img_key)
        if not has_img:
            row.pop("images", None)
            row.pop("image", None)
            noimg.append(row["sku"])
        row["keywords"] = ["Dirmak", row["sku"], it["kod"], row["name"]]
        row["specs"] = specs_text(row)
        if is_new:
            by_dept[row["dept"]].append(row)
            added.append(row["sku"])
        else:
            updated.append(row["sku"])
        report_items.append({"kod": it["kod"], "sku": row["sku"], "liste_eur": it["eur"], "tl": row["fiyat_tl"], "yeni": is_new, "gorsel": img_key if has_img else None})

    for key, row in existing.items():
        if key in seen:
            continue
        # katalogda (fiyat listesi) olmayan eski satirlar siteden kaldirilir
        for lst in by_dept.values():
            for i, r in enumerate(lst):
                if r is row:
                    del lst[i]
                    break
        teklif.append(row["sku"])

    print("guncellenen", len(updated), "yeni", len(added), "teklif(listede yok)", len(teklif), "gorselsiz", noimg)
    print("YENI:", added)
    print("TEKLIF:", teklif)
    if mode != "apply":
        for r in report_items[:12]:
            print(r)
        return
    for fp, text, data in files:
        pretty = text.startswith("[\n") or text.startswith("[\r\n")
        body = json.dumps(data, ensure_ascii=False, indent=2 if pretty else None, separators=None if pretty else (",", ":"))
        if not body.endswith("\n"):
            body += "\n"
        if body != text:
            fp.write_text(body, encoding="utf-8", newline="\n")
            print("wrote", fp.name)
    REPORT.write_text(json.dumps({"kur": float(kur), "tarih": tarih, "guncellenen": updated, "yeni": added, "teklif": teklif, "gorselsiz": noimg, "satirlar": report_items}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "dry")
