/**
 * Pişirme kategori PLP v2 — tek dosya, EqCategoryShell/catalog bağımlılığı yok.
 */
(function () {
  'use strict';

  function __plpT(k, fb, vars) {
    var s = fb || k;
    try {
      if (typeof window.eqT === 'function') {
        var v = window.eqT(k, null);
        if (v != null && v !== k) s = v;
      }
    } catch (_) {}
    if (vars) {
      Object.keys(vars).forEach(function (kk) {
        var val = vars[kk];
        s = String(s).replace(new RegExp('\\{' + kk + '\\}', 'g'), val);
        s = String(s).replace(new RegExp('%\\{' + kk + '\\}', 'g'), val);
      });
    }
    return s;
  }

  function displayProductName(item) {
    var n = item && item.n != null ? String(item.n) : '';
    if (!n) return '';
    n = decodeHtmlEntitiesPlp(n);
    if (window.eqLang === 'en' && typeof window.eqProductNameEn === 'function') {
      return window.eqProductNameEn(n, item.raw);
    }
    return n;
  }

  function decodeHtmlEntitiesPlp(s) {
    if (typeof window.eqDecodeHtmlEntities === 'function') {
      return window.eqDecodeHtmlEntities(s);
    }
    var t = String(s || '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#(\d+);/g, function (_, n) {
        return String.fromCharCode(Number(n));
      })
      .replace(/&#x([0-9a-f]+);/gi, function (_, hex) {
        return String.fromCharCode(parseInt(hex, 16));
      });
    try {
      return t.normalize('NFC');
    } catch (_) {
      return t;
    }
  }

  var PAGE_SIZE = 24;
  var CATALOG_V = '20261222-va-gizli';

  function isSiteHiddenProduct(row) {
    if (!row || typeof row !== 'object') return false;
    if (row.site_gizli === true) return true;
    var brand = String(row.brand || '').trim().toLocaleLowerCase('tr');
    if (brand === 'victoria arduino') return true;
    return String(row.id || '').toLowerCase().indexOf('victoria-arduino__') === 0;
  }

  function visibleCatalogRows(rows) {
    if (!Array.isArray(rows)) return [];
    return rows.filter(function (row) {
      return !isSiteHiddenProduct(row);
    });
  }
  var DEPT = (document.body && document.body.getAttribute('data-eq-dept')) || 'pisirme';
  /* Next.js URL slug → katalog dept id (data/dept/*.json) */
  if (DEPT === 'market-reyonlari') DEPT = 'market-reyon';
  var deptCoverImg = '';

  var state = {
    all: [],
    ready: false,
    activeTiles: [],
    brands: [],
    olcu: [],
    energy: [],
    kuvetGn: [],
    buzdolapTip: [],
    pisirmeTip: [],
    kahveMakineTip: [],
    kahveGrup: [],
    komurluIzgaraGrup: [],
    q: '',
    sort: '',
    priceMin: '',
    priceMax: '',
    loadedCount: 24,
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
  }

  function lc(s) {
    return String(s || '').toLocaleLowerCase('tr');
  }

  function parsePrice(p) {
    var s = String(p || '')
      .split('\n')[0]
      .replace(/\./g, '')
      .replace(',', '.')
      .replace(/[^\d.]/g, '');
    var n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  }

  /** Kart fiyatı — eq-price-display yoksa da çalışır. */
  function displayPriceForRow(row, opts) {
    opts = opts || {};
    if (!row) return '';
    if (row.price_display) return String(row.price_display);
    if (window.EqustoPriceDisplay && typeof window.EqustoPriceDisplay.formatCard === 'function') {
      return window.EqustoPriceDisplay.formatCard(row, opts);
    }
    if (row.fiyat_bekleniyor || /teklif\s+iste|teklif\s+için/i.test(String(row.price || ''))) {
      return opts.quoteLabel || __plpT('plp.quote_contact', 'Teklif için iletişim');
    }
    var n = 0;
    if (Number(row.fiyat_tl) > 0) n = Number(row.fiyat_tl);
    if (!(n > 0)) {
      var full = String(row.price || '');
      var dahil = full.match(/K\s*D\s*V\s*[Dd]ahil[^\d]*([\d.,]+)/i);
      if (dahil) n = parsePrice(dahil[1]);
      if (!(n > 0)) {
        var line0 = full.split('\n')[0] || '';
        var net = parsePrice(line0);
        if (net > 0 && /\+?\s*K\s*D\s*V/i.test(line0)) n = Math.round(net * 1.2 * 100) / 100;
        else if (net > 0) n = net;
      }
    }
    if (!(n > 0)) return '';
    return (
      '₺' +
      n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      ' TL'
    );
  }

  function formatPrice(p, raw) {
    return displayPriceForRow(raw || null, {
      quoteLabel: __plpT('plp.quote_contact', 'Teklif için iletişim'),
    });
  }

  /** Fiyatı kapalı / teklif kalemi — kartta lead CTA göster */
  function isPlpQuoteUnit(u) {
    var raw = u && u.raw;
    var p = String((u && u.p) || '');
    if (raw) {
      if (raw.fiyat_bekleniyor) return true;
      if (Number(raw.fiyat_tl) > 0) return false;
      if (/teklif\s+iste|teklif\s+i[çc]in/i.test(String(raw.price || ''))) return true;
    }
    return /teklif/i.test(p);
  }

  function plpQuoteWaMsg(u) {
    var name = displayProductName(u);
    var sku = '';
    if (u && u.raw) sku = String(u.raw.sku || u.raw.model || u.raw.urun_kodu || '').trim();
    return (
      'Merhaba, Equsto’dan teklif istiyorum:\n' +
      name +
      (sku ? '\nKod: ' + sku : '')
    );
  }

  function isPlpTechnicalImg(rel) {
    var s = String(rel || '').split('?')[0].replace(/\\/g, '/');
    var fn = s.split('/').pop().toLowerCase();
    if (/kesit/i.test(fn)) return true;
    if (/[-_]model-\d+\.(jpe?g|webp|png|gif)$/i.test(fn)) return true;
    if (/\/atalay\/p\d{2,3}\/atalay-adst-/i.test(s)) return true;
    return false;
  }

  function pickPlpHeroImage(images) {
    if (!images || !images.length) return '';
    var i;
    for (i = 0; i < images.length; i++) {
      var fn = String(images[i] || '')
        .split('/')
        .pop()
        .toLowerCase();
      if (/kapak/i.test(fn)) return images[i];
    }
    for (i = 0; i < images.length; i++) {
      if (!isPlpTechnicalImg(images[i])) return images[i];
    }
    return images[0];
  }

  function imgSrc(p) {
    if (!p) return '';
    if (typeof window.eqProductImgSrc === 'function') {
      try {
        var resolved = window.eqProductImgSrc(p);
        if (resolved) return resolved;
      } catch (_) {}
    }
    var s = String(p).replace(/\\/g, '/').replace(/^\.\//, '');
    if (/^caglayan-market\//i.test(s) || /^prosogutma-market\//i.test(s)) {
      return '/data/' + s.replace(/^data\//, '');
    }
    if (/^https?:\/\//i.test(s)) {
      if (/cdn\.shopify\.com\/s\/files\//i.test(s)) return s;
      try {
        if (typeof window.eqAllowRemoteImages === 'function' && window.eqAllowRemoteImages()) return s;
      } catch (_) {}
      return '';
    }
    if (s.charAt(0) === '/') return s;
    if (/^images\/catalog\//i.test(s)) return '/' + s;
    if (/^images\/home\//i.test(s)) return '/' + s;
    if (typeof window.equstoDataAssetHref === 'function') {
      try {
        return window.equstoDataAssetHref(s);
      } catch (_) {}
    }
    return '/data/' + s.replace(/^data\//, '');
  }

  /** __eqImgFail için katalog yolu (yerel /images + CDN yedek). */
  function plpImgRawAttr(rawPath) {
    var s = String(rawPath || '')
      .trim()
      .replace(/\\/g, '/');
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return '';
    if (/^\/images\/(catalog|home)\//i.test(s)) return s.replace(/^\//, '');
    if (/^images\/(catalog|home)\//i.test(s)) return s;
    if (/^\/data\/images\//i.test(s)) return 'images/' + s.replace(/^\/data\/images\//i, '');
    if (/^images\//i.test(s)) return s;
    if (/\.(jpe?g|png|webp|gif)(\?|#|$)/i.test(s)) return 'images/' + s.replace(/^\/+/, '');
    return '';
  }

  function dimLabelFromMm(g, d, y) {
    if (typeof window.eqDimLabelFromMm === 'function') return window.eqDimLabelFromMm(g, d, y);
    if (!g || !d || !y) return '';
    return g + '×' + d + '×' + y;
  }

  /** Tezgah PLP — mm cinsinden, birim ibaresi yok */
  function dimLabelTezgahFromMm(g, d, y) {
    if (typeof window.eqDimTezgahLabelFromMm === 'function') return window.eqDimTezgahLabelFromMm(g, d, y);
    return dimLabelFromMm(g, d, y);
  }

  function stripDimUnitSuffix(s) {
    if (typeof window.eqStripDimUnitSuffix === 'function') return window.eqStripDimUnitSuffix(s);
    return String(s || '').replace(/[x*]/gi, '×').replace(/\s*(?:mm|cm)\b\.?/gi, '').trim();
  }

  function parseLenToMm(raw) {
    var s = String(raw || '')
      .trim()
      .split('+')[0]
      .trim();
    var m = s.match(/([\d.,]+)\s*(mm|cm|m)?/i);
    if (!m) return 0;
    var v = parseFloat(String(m[1]).replace(',', '.'));
    if (!v) return 0;
    var u = String(m[2] || '').toLowerCase();
    if (u === 'cm') return Math.round(v * 10);
    if (u === 'm') return Math.round(v * 1000);
    if (u === 'mm') return Math.round(v);
    return v >= 300 ? Math.round(v) : Math.round(v * 10);
  }

  function specLinesFromRaw(raw) {
    if (raw && raw.teknik_ozellikler && raw.teknik_ozellikler.length) {
      return raw.teknik_ozellikler;
    }
    if (raw && raw.specs) return String(raw.specs).split('\n');
    return [];
  }

  function parseDimsFromTeknik(raw) {
    var lines = specLinesFromRaw(raw);
    var g = 0;
    var d = 0;
    var y = 0;
    for (var i = 0; i < lines.length; i++) {
      var t = String(lines[i] || '');
      var mg = t.match(/Genişlik:\s*([^,\n]+)/i);
      var md = t.match(/Derinlik:\s*([^,\n]+)/i);
      var my = t.match(/Yükseklik:\s*([^,\n]+)/i);
      if (mg) g = parseLenToMm(mg[1]) || g;
      if (md) d = parseLenToMm(md[1]) || d;
      if (my) y = parseLenToMm(my[1]) || y;
    }
    if (g && d && y) return dimLabelTezgahFromMm(g, d, y);
    if (g && d) return dimLabelTezgahFromMm(g, d, y || 850);
    if (g) return dimLabelTezgahFromMm(g, d || 700, y || 850);
    return '';
  }

  /** Yüksel / Portabianco specs — Ölçü (cm): 159x84x91 */
  function parseDimsFromSpecsOlcu(raw) {
    var lines = specLinesFromRaw(raw);
    for (var i = 0; i < lines.length; i++) {
      var t = String(lines[i] || '');
      var mCm = t.match(
        /Ölçü\s*\(cm\):\s*(\d{2,4})\s*[xX×]\s*(\d{2,4})\s*[xX×]\s*(\d{2,4})/i
      );
      if (mCm) {
        return dimLabelTezgahFromMm(+mCm[1] * 10, +mCm[2] * 10, +mCm[3] * 10);
      }
      var mMm = t.match(
        /Ebat\s*\(mm\):\s*(\d{2,4})\s*[xX×]\s*(\d{2,4})\s*[xX×]\s*(\d{2,4})/i
      );
      if (mMm) return dimLabelFromMm(+mMm[1], +mMm[2], +mMm[3]);
    }
    return '';
  }

  /** Öztiryakiler web specs — En/Boy/Yükseklik (mm) */
  function parseOztiEnBoyDims(raw) {
    var lines = specLinesFromRaw(raw);
    var g = 0;
    var d = 0;
    var y = 0;
    for (var i = 0; i < lines.length; i++) {
      var t = String(lines[i] || '');
      var me = t.match(/En\s*\(mm\):\s*([\d.,]+)/i);
      var mb = t.match(/Boy\s*\(mm\):\s*([\d.,]+)/i);
      var my = t.match(/Yükseklik\s*\(mm\):\s*([\d.,]+)/i);
      if (me) g = parseLenToMm(me[1] + ' mm') || g;
      if (mb) d = parseLenToMm(mb[1] + ' mm') || d;
      if (my) y = parseLenToMm(my[1] + ' mm') || y;
    }
    if (g && d && y) return dimLabelFromMm(g, d, y);
    return '';
  }

  function isOztiBrandRow(raw) {
    if (!raw) return false;
    var b = lc(raw.brand || raw.oem_brand || '');
    return b.indexOf('oztiryakiler') >= 0 || b.indexOf('öztiryakiler') >= 0;
  }

  function parseOztiSkuDims(sku) {
    var k = String(sku || '')
      .trim()
      .toUpperCase();
    var m = k.match(/\.N\d\.(\d{5})\.\d{2}$/);
    if (m) {
      var code = m[1];
      var g = Number(code.slice(0, 2)) * 100;
      var d = Number(code.slice(2, 4)) * 100;
      var y = Number(code.slice(4, 5)) * 100;
      if (g >= 400 && d >= 300 && y >= 100) {
        return dimLabelTezgahFromMm(g, d, y);
      }
    }
    return '';
  }

  function parseTezgahDimsFromName(name) {
    var s = String(name || '');
    var mStar3 = s.match(/(\d{2,4})\*(\d{2,3})\*(\d{2,4})/);
    if (mStar3) {
      return dimLabelTezgahFromMm(+mStar3[1] * 10, +mStar3[2] * 10, +mStar3[3] * 10);
    }
    var mCm = s.match(/(\d{2,4})\s*[xX×]\s*(\d{2,4})\s*[xX×]\s*(\d{2,4})\s*cm\b/i);
    if (mCm) {
      return dimLabelTezgahFromMm(+mCm[1] * 10, +mCm[2] * 10, +mCm[3] * 10);
    }
    var mMm = s.match(/(\d{2,4})\s*[xX×]\s*(\d{2,4})\s*[xX×]\s*(\d{2,4})\s*mm\.?/i);
    if (mMm) {
      return dimLabelTezgahFromMm(+mMm[1], +mMm[2], +mMm[3]);
    }
    var pairs = [];
    var re2 = /(\d{2,4})\*(\d{2,3})(?!\*\d)/g;
    var m2;
    while ((m2 = re2.exec(s))) {
      pairs.push([+m2[1], +m2[2]]);
    }
    if (pairs.length) {
      pairs.sort(function (a, b) {
        return b[0] - a[0] || b[1] - a[1];
      });
      var p = pairs[0];
      return dimLabelTezgahFromMm(p[0] * 10, p[1] * 10, 850);
    }
    var mLen = s.match(/(?:^|[^\d.])(\d{3,4})\s*mm\b/i);
    if (mLen) {
      return dimLabelTezgahFromMm(+mLen[1], 700, 900);
    }
    var m2x = s.match(/(\d{2,4})\s*[xX×]\s*(\d{2,4})(?:\s*cm|\b)/i);
    if (m2x) {
      return dimLabelTezgahFromMm(+m2x[1] * 10, +m2x[2] * 10, 850);
    }
    return '';
  }

  function parseTezgahLikWidth(name) {
    var s = String(name || '');
    var mLik = s.match(/(?:^|\s)(\d{2,3})\s*L[IİI]K(?:\s|$)/i);
    if (!mLik) return '';
    var w = Number(mLik[1]) * 10;
    var dep = /700\s*SER/i.test(s) ? 700 : 600;
    return dimLabelTezgahFromMm(w, dep, 850);
  }

  /** Öztiryakiler soğuk/derin dondurucu oda (7919.CR / 7919.DF) — PDF ölçü istisnaları. */
  var OZTI_PANEL_DIMS_MM = {
    '7919.CR1517.00': [1500, 1750, 2400],
    '7919.CR2022.00': [2000, 2250, 2400],
    '7919.CR2517.00': [2500, 1750, 2400],
    '7919.CR3017.00': [3000, 1750, 2400],
    '7919.DF1517.00': [1500, 1750, 2400],
    '7919.DF2015.00': [2500, 1500, 2400],
    '7919.DF2020.00': [2000, 2250, 2400],
    '7919.DF2022.00': [2000, 2000, 2400],
    '7919.DF2517.00': [2500, 1750, 2400],
    '7919.DF3017.00': [3000, 1750, 2400],
  };

  function oztiPanelDimsFromSku(sku) {
    var k = String(sku || '')
      .trim()
      .toUpperCase();
    if (!k) return null;
    if (OZTI_PANEL_DIMS_MM[k]) return OZTI_PANEL_DIMS_MM[k];
    var m = k.match(/^7919\.(DF|CR)(\d{2})(\d{2})\.00$/);
    if (!m) return null;
    return [Number(m[2]) * 100, Number(m[3]) * 100, 2400];
  }

  function parseDimsFromName(name) {
    var s = String(name || '');
    var mStar = s.match(/(\d{2,4})\*(\d{2,3})\*(\d{2,4})/);
    if (mStar) {
      return dimLabelFromMm(+mStar[1] * 10, +mStar[2] * 10, +mStar[3] * 10);
    }
    var mCm = s.match(/(\d{2,4})\s*[xX×]\s*(\d{2,4})\s*[xX×]\s*(\d{2,4})\s*cm\b/i);
    if (mCm) {
      return dimLabelFromMm(+mCm[1] * 10, +mCm[2] * 10, +mCm[3] * 10);
    }
    var mMm = s.match(/(\d{2,4})\s*[xX×]\s*(\d{2,4})\s*[xX×]\s*(\d{2,4})\s*mm\.?/i);
    if (mMm) {
      return dimLabelFromMm(+mMm[1], +mMm[2], +mMm[3]);
    }
    return '';
  }

  function isInoksanCatalogRow(raw) {
    if (!raw) return false;
    var sku = String(raw.sku || raw.urun_kodu || raw.model || '')
      .trim()
      .toUpperCase();
    if (/^INO-/.test(sku)) return true;
    var id = String(raw.id || '');
    if (id.indexOf('inoksan__') === 0) return true;
    var b = lc(raw.brand || raw.oem_brand || '');
    return b.indexOf('inoksan') >= 0;
  }

  function isElectroluxCatalogRow(raw) {
    if (!raw) return false;
    if (String(raw.kaynak || '') === 'electrolux-professional') return true;
    var id = String(raw.id || '');
    if (id.indexOf('electrolux-professional__') === 0) return true;
    var b = lc(raw.brand || raw.oem_brand || '');
    return b.indexOf('electrolux') >= 0;
  }

  /** Electrolux specs — yalnızca Dış boyutlar satırları (sırt ölçüleri karışmasın). */
  function parseElectroluxDimsFromSpecs(raw) {
    var lines = [];
    if (raw && raw.teknik_ozellikler && raw.teknik_ozellikler.length) {
      lines = raw.teknik_ozellikler;
    } else if (raw && raw.specs) {
      lines = String(raw.specs).split('\n');
    }
    var g = 0;
    var d = 0;
    var y = 0;
    for (var i = 0; i < lines.length; i++) {
      var t = String(lines[i] || '');
      if (!/dış\s*boyutlar/i.test(t)) continue;
      var mg = t.match(/Genişlik:\s*([^,\n]+)/i);
      var md = t.match(/Derinlik:\s*([^,\n]+)/i);
      var my = t.match(/Yükseklik:\s*([^,\n]+)/i);
      if (mg) g = parseLenToMm(mg[1]) || g;
      if (md) d = parseLenToMm(md[1]) || d;
      if (my) y = parseLenToMm(my[1]) || y;
    }
    if (g && d && y) return dimLabelFromMm(g, d, y);
    if (g && d) return g + '×' + d;
    if (g) return String(g);

    var name = String((raw && raw.name) || '');
    var mW = name.match(/-\s*(\d{3,4})\s*mm\b/i) || name.match(/(\d{3,4})\s*mm\b/i);
    if (mW) {
      g = Number(mW[1]);
      var specText = String((raw && raw.specs) || '');
      var mD = specText.match(/(\d+)\s*mm\s*derinlik/i);
      var depth = mD ? Number(mD[1]) : 0;
      if (g && depth) return g + '×' + depth;
      if (g) return String(g);
    }
    return '';
  }

  function formatElectroluxKodLine(raw) {
    var kod = String(
      (raw && (raw.electrolux_cod || raw.urun_kodu || raw.sku)) || ''
    ).trim();
    if (!kod || !/^\d{5,7}$/.test(kod)) return '';
    return __plpT('pdp.product_code_prefix', 'Ürün kodu:') + ' ' + kod;
  }

  /** İnoksan Excel: uzunluk×genişlik×yükseklik (modül genişliği × derinlik × yükseklik). */
  function formatInoksanOlculer(raw) {
    var o = raw && raw.olculer;
    if (!o) return '';
    var u = Number(o.uzunluk_mm);
    var g = Number(o.genislik_mm);
    var y = Number(o.yukseklik_mm);
    if (u && g && y) return dimLabelFromMm(u, g, y);
    return '';
  }

  /** PLP kart alt satırı — olculer, ürün adı veya Öztiryakiler oda kodu. */
  function formatOlculerLine(raw) {
    if (!raw) return '';
    if (raw.olcu_etiket) return stripDimUnitSuffix(raw.olcu_etiket);

    if (isInoksanCatalogRow(raw)) {
      var inoDim = formatInoksanOlculer(raw);
      if (inoDim) return inoDim;
    }

    if (isElectroluxCatalogRow(raw)) {
      var elxDim = parseElectroluxDimsFromSpecs(raw);
      if (elxDim) return elxDim;
    }

    if (DEPT === 'tezgah') {
      var tezgahName = parseTezgahDimsFromName(raw.name);
      if (tezgahName) return tezgahName;
      var tezgahSku = parseOztiSkuDims(raw.sku || raw.model || raw.urun_kodu);
      if (tezgahSku) return tezgahSku;
      var tezgahLik = parseTezgahLikWidth(raw.name);
      if (tezgahLik) return tezgahLik;
      var tezgahTeknik = parseDimsFromTeknik(raw);
      if (tezgahTeknik) return tezgahTeknik;
    }

    var o = raw.olculer;
    if (o) {
      var g = Number(o.genislik_mm);
      var d = Number(o.derinlik_mm);
      var y = Number(o.yukseklik_mm);
      if (g && d && y) {
        var nameHasDim = /[xX×*]\s*\d/.test(String(raw.name || ''));
        var looksLikeSink = DEPT === 'tezgah' && g < 800;
        if (!nameHasDim && !looksLikeSink) {
          return DEPT === 'tezgah' ? dimLabelTezgahFromMm(g, d, y) : dimLabelFromMm(g, d, y);
        }
      } else if (DEPT === 'market-reyon' && g > 0 && !d && !y) {
        return String(g);
      }
    }

    var fromSpecsOlcu = parseDimsFromSpecsOlcu(raw);
    if (fromSpecsOlcu) return fromSpecsOlcu;

    var fromName = parseDimsFromName(raw.name);
    if (fromName) return fromName;

    if (isOztiRow(raw) || isOztiBrandRow(raw)) {
      var oztiWeb = parseOztiEnBoyDims(raw);
      if (oztiWeb) return oztiWeb;
      var oztiTeknik = parseDimsFromTeknik(raw);
      if (oztiTeknik) return oztiTeknik;
    }

    var panel = oztiPanelDimsFromSku(raw.sku || raw.model || raw.urun_kodu);
    if (panel) return dimLabelFromMm(panel[0], panel[1], panel[2]);
    return '';
  }

  function formatPriceNote() {
    return '';
  }

  function productUrl(item) {
    var raw = item.raw;
    if (raw && typeof window.eqProductPath === 'function') {
      var idSlug =
        typeof window.eqProductSlug === 'function'
          ? window.eqProductSlug(raw)
          : String(raw.id || '').trim();
      if (idSlug) {
        return window.eqProductPath(DEPT, idSlug);
      }
    }
    if (raw && raw.equstoPage && typeof window.eqAttrPath === 'function') {
      return window.eqAttrPath(raw.equstoPage);
    }
    if (DEPT === 'market-reyon' && raw && raw.slug) {
      var base =
        typeof window.equstoUrl === 'function'
          ? window.equstoUrl('marketReyon')
          : '/shop/market-reyonlari';
      var path = base.replace(/\/$/, '') + '/' + encodeURIComponent(raw.slug);
      return typeof window.eqAttrPath === 'function' ? window.eqAttrPath(path) : path;
    }
    var slug =
      (typeof window.eqCategoryToUrunlerSeg === 'function'
        ? window.eqCategoryToUrunlerSeg(item.c)
        : null) || DEPT;
    var path =
      typeof window.eqProductSlug === 'function'
        ? window.eqProductSlug({ brand: item.b, name: item.n, b: item.b, n: item.n })
        : (function () {
            var name = lc(item.n).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
            var brand = lc(item.b).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
            return (brand ? brand + '-' : '') + name;
          })();
    if (typeof window.eqProductPath === 'function') {
      return window.eqProductPath(slug, path);
    }
    return '/shop/' + slug + '/' + path;
  }

  function deptTiles() {
    if (window.EqDeptTips && window.EqDeptTips.tilesFor) {
      return window.EqDeptTips.tilesFor(DEPT);
    }
    return [];
  }

  function tileMatch(u, tile) {
    if (window.EqDeptTips && window.EqDeptTips.tileMatchProduct) {
      return window.EqDeptTips.tileMatchProduct(u, tile);
    }
    return tile && tile.slug && u.c === tile.slug;
  }

  function findTile(id) {
    var tiles = deptTiles();
    for (var i = 0; i < tiles.length; i++) {
      if (tiles[i].id === id) return tiles[i];
    }
    return null;
  }

  function productSearchHaystack(u) {
    var hay = lc(u.n + ' ' + u.b + ' ' + (u.c || ''));
    if (u.tip_kodu) hay += ' ' + lc(u.tip_kodu);
    if (DEPT === 'market-reyon' && u.raw) {
      hay += ' ' + lc(u.raw.series || '') + ' ' + lc(u.raw.specs || '');
    } else if (u.raw && u.raw.specs) {
      hay += ' ' + lc(String(u.raw.specs).slice(0, 400));
    }
    return hay;
  }

  function matchSearchQuery(hay, q) {
    var qs = lc(q).trim();
    if (!qs) return true;
    if (hay.indexOf(qs) >= 0) return true;
    var words = qs.split(/\s+/).filter(function (w) {
      return w.length > 0;
    });
    if (words.length < 2) return false;
    for (var i = 0; i < words.length; i++) {
      if (hay.indexOf(words[i]) < 0) return false;
    }
    return true;
  }

  function isOztiRow(raw) {
    if (!raw) return false;
    var k = String(raw.kaynak || raw.kaynak_fiyat_listesi || '');
    if (/^ozti/i.test(k)) return true;
    if (String(raw.dept || '') === 'set-ustu-mutfak') return true;
    return false;
  }

  /** Excel TL liste — canlı kur ile EUR gibi çarpılmasın. */
  function isOztiListeTlRow(raw) {
    if (!raw) return false;
    var p = String(raw.para_birimi || '').trim().toUpperCase();
    return p === 'TL' || p === 'TRY';
  }

  function isCayExcludedFromKahve(item) {
    if (!item) return false;
    var raw = item.raw || {};
    var kod = String(raw.urun_kodu || raw.sku || raw.model || '')
      .replace(/\s+/g, '')
      .toUpperCase();
    var n = lc(item.n || '');
    if (/^8574\.CM/i.test(kod)) return true;
    if (/^8573\./.test(kod) && !/^8573\.000/.test(kod)) return true;
    if (/^8573\.000/.test(kod)) return true;
    if (n.indexOf('kahveci deml') >= 0) return true;
    if (n.indexOf('çay mak') >= 0 || n.indexOf('cay mak') >= 0) return true;
    if (n.indexOf('çay kazan') >= 0 || n.indexOf('cay kazan') >= 0) return true;
    return false;
  }

  function isYukselIstifPartRow(item) {
    if (!item) return false;
    var raw = item.raw || item;
    var nm = lc(item.n || raw.name || '');
    var br = lc(item.b || raw.brand || '');
    if (!/yuksel/.test(br + ' ' + nm + ' ' + lc(raw.kaynak_fiyat_listesi || raw.kaynak || ''))) {
      return false;
    }
    if (/katli\s*raflar|tier\s*shelving/.test(nm)) return false;
    var mod = String(raw.model || raw.sku || '').replace(/\s+/g, '');
    if (/^\d{2}-x-\d+-x-\d+/i.test(mod)) return false;
    return true;
  }

  function skipItem(item) {
    if (DEPT === 'istif' && isYukselIstifPartRow(item)) return true;
    if (
      DEPT === 'istif' &&
      window.EqDeptTips &&
      typeof window.EqDeptTips.isPortashelfCopArabasi === 'function' &&
      window.EqDeptTips.isPortashelfCopArabasi(item)
    ) {
      return true;
    }
    if (DEPT === 'kuvetler') {
      if (!(item && item.raw && isOztiRow(item.raw))) return true;
      if (window.EqDeptTips && typeof window.EqDeptTips.isKuvetProduct === 'function') {
        return !window.EqDeptTips.isKuvetProduct(item);
      }
      return false;
    }
    if (DEPT === 'set-ustu-mutfak') {
      return !(item && item.raw && isOztiRow(item.raw));
    }
    if (DEPT === 'kahve' && isCayExcludedFromKahve(item)) return true;
    if (DEPT !== 'market-reyon') {
      if (window.EqDeptTips && window.EqDeptTips.excludeFromDeptView) {
        if (window.EqDeptTips.excludeFromDeptView(DEPT, item)) return true;
      }
    }
    var n = lc(item.n);
    var c = lc(item.c);
    if (c !== 'doner-ocaklari-' && c !== 'doner-ocaklari') return false;
    if (n.indexOf('sarma aya') !== -1) return true;
    if (n.indexOf('döner aya') !== -1 && n.indexOf('oca') === -1) return true;
    return false;
  }

  function brandKey(u) {
    if (window.EqDeptCmFacets && window.EqDeptCmFacets.productBrand) {
      return window.EqDeptCmFacets.productBrand(u);
    }
    if (window.EqDeptCmFacets && window.EqDeptCmFacets.facetBrandKey) {
      return window.EqDeptCmFacets.facetBrandKey((u && u.fb) || (u && u.b) || '');
    }
    return (u && u.fb) || (u && u.b) || '';
  }

  function normalizeRow(x) {
    if (typeof window.eqSanitizeVendorProduct === 'function') {
      window.eqSanitizeVendorProduct(x);
    }
    var b = (x.brand || '').trim();
    var n = decodeHtmlEntitiesPlp(x.name || '');
    if (typeof window.eqSimplifyTezgahDavlumbazName === 'function') {
      n = window.eqSimplifyTezgahDavlumbazName(n, { dept: DEPT, category: x.category || '' });
    }
    if (typeof window.eqPolishDisplayText === 'function') {
      n = window.eqPolishDisplayText(n);
    }
    var fb = b;
    if (
      window.EqDeptTips &&
      typeof window.EqDeptTips.isCambroIstifProduct === 'function' &&
      window.EqDeptTips.isCambroIstifProduct({ n: n, b: b, raw: x, sku: x.sku || x.urun_kodu || x.model })
    ) {
      fb = 'Cambro';
    } else if (window.EqDeptCmFacets && window.EqDeptCmFacets.resolveFacetBrand) {
      fb =
        window.EqDeptCmFacets.resolveFacetBrand(
          b,
          n,
          x.sku || x.urun_kodu || x.model,
          x.oem_brand
        ) ||
        (x.oem_brand ? String(x.oem_brand).trim() : '') ||
        b;
    } else if (x.oem_brand) {
      fb = String(x.oem_brand).trim();
    }
    var row = x;
    if (
      window.EqustoKurLive &&
      typeof window.EqustoKurLive.applyRowPrices === 'function' &&
      !isOztiListeTlRow(x)
    ) {
      row = window.EqustoKurLive.applyRowPrices(x) || x;
    }
    var priceLine = displayPriceForRow(row);
    var imgRel = '';
    if (row.images && row.images.length) {
      imgRel = pickPlpHeroImage(row.images);
    }
    // İnoksan STP180 görseli CDN'de hatalı (ocak resmi). Geçici olarak STP150 ile değiştir.
    if (row && row.id === 'inoksan__ino-stp180' && imgRel && /ino-stp180\.jpg$/i.test(String(imgRel))) {
      imgRel = 'images/catalog/inoksan/web/ino-stp150.jpg';
    }
    var ozSku = String(row.sku || row.urun_kodu || row.model || '');
    if (row.category === 'soguk-odalar' || /7919\.CR/i.test(ozSku)) {
      imgRel = 'images/catalog/soguk-oda/soguk-oda-vitrin.png';
    }
    if (!imgRel && isOztiRow(row)) {
      if (typeof window.eqOztiWebRelFromSku === 'function') {
        imgRel = window.eqOztiWebRelFromSku(row.sku || row.model || row.urun_kodu) || imgRel;
      }
      if (!imgRel && typeof window.eqOztiAxImageFromSku === 'function') {
        imgRel = window.eqOztiAxImageFromSku(row.sku || row.model || row.urun_kodu) || imgRel;
      }
    }
    var imgOut = '';
    var shopifyImg = String(row.shopify_image || '').trim();
    var isUrbanBar = /urban\s*bar/i.test(fb || b || '');
    if (imgRel) imgOut = imgSrc(imgRel) || '';
    if (isUrbanBar && shopifyImg && /^https:\/\/cdn\.shopify\.com\//i.test(shopifyImg)) {
      try {
        var host = (location.hostname || '').toLowerCase();
        if (host === 'equsto.com' || host.slice(-12) === '.equsto.com') {
          imgOut = shopifyImg;
        }
      } catch (_) {}
    }
    if (!imgOut && shopifyImg) imgOut = shopifyImg;
    if (!imgOut && isOztiRow(row) && ozSku && typeof window.eqOztiAxImageFromSku === 'function') {
      imgOut = window.eqOztiAxImageFromSku(ozSku) || '';
    }
    return {
      c: row.category || '',
      b: b,
      fb: fb,
      n: n,
      p: priceLine,
      img: imgOut,
      tip_kodu: row.tip_kodu || row.tipKodu || '',
      raw: row,
    };
  }

  function filtered() {
    var list = state.all;
    if (state.activeTiles.length) {
      list = list.filter(function (u) {
        for (var ti = 0; ti < state.activeTiles.length; ti++) {
          var tile = findTile(state.activeTiles[ti]);
          if (tile && tileMatch(u, tile)) return true;
        }
        return false;
      });
    }
    if (state.brands.length) {
      list = list.filter(function (u) {
        return state.brands.indexOf(brandKey(u)) >= 0;
      });
    }
    if (state.olcu.length && window.EqOlcuFacets) {
      list = list.filter(function (u) {
        return window.EqOlcuFacets.hitMatchesAnyFacet(
          { name: u.n, n: u.n, category: u.c, raw: u.raw },
          state.olcu,
          DEPT,
        );
      });
    }
    if (state.kuvetGn.length && window.EqKuvetGnFacets) {
      list = list.filter(function (u) {
        return window.EqKuvetGnFacets.hitMatchesAnyFacet(
          { name: u.n, n: u.n, category: u.c, raw: u.raw },
          state.kuvetGn,
        );
      });
    }
    if (state.buzdolapTip.length && window.EqBuzdolapFacets) {
      list = list.filter(function (u) {
        return window.EqBuzdolapFacets.hitMatchesAnyFacet(
          { name: u.n, n: u.n, category: u.c, raw: u.raw },
          state.buzdolapTip,
        );
      });
    }
    if (state.pisirmeTip.length && window.EqPisirmeFacets) {
      list = list.filter(function (u) {
        return window.EqPisirmeFacets.hitMatchesAnyFacet(
          { name: u.n, n: u.n, category: u.c, raw: u.raw },
          state.pisirmeTip,
        );
      });
    }
    if (state.kahveMakineTip.length && window.EqKahveFacets) {
      list = list.filter(function (u) {
        return window.EqKahveFacets.hitMatchesAnyMakine(
          { name: u.n, n: u.n, category: u.c, brand: u.b, fb: u.fb, raw: u.raw },
          state.kahveMakineTip,
        );
      });
    }
    if (state.kahveGrup.length && window.EqKahveFacets) {
      list = list.filter(function (u) {
        return window.EqKahveFacets.hitMatchesAnyGrup(
          { name: u.n, n: u.n, category: u.c, brand: u.b, fb: u.fb, raw: u.raw },
          state.kahveGrup,
        );
      });
    }
    if (state.komurluIzgaraGrup.length && window.EqKomurluIzgaraFacets) {
      list = list.filter(function (u) {
        return window.EqKomurluIzgaraFacets.hitMatchesAnyFacet(
          { name: u.n, n: u.n, category: u.c, raw: u.raw },
          state.komurluIzgaraGrup,
        );
      });
    }
    if (state.energy.length && window.EqDeptCmFacets) {
      list = list.filter(function (u) {
        for (var ei = 0; ei < state.energy.length; ei++) {
          if (window.EqDeptCmFacets.matchEnergy(u, state.energy[ei])) return true;
        }
        return false;
      });
    }
    if (state.priceMin !== '') {
      var lo = Number(state.priceMin);
      list = list.filter(function (u) {
        return parsePrice(u.p) >= lo;
      });
    }
    if (state.priceMax !== '') {
      var hi = Number(state.priceMax);
      list = list.filter(function (u) {
        var n = parsePrice(u.p);
        return !n || n <= hi;
      });
    }
    if (state.q) {
      list = list.filter(function (u) {
        return matchSearchQuery(productSearchHaystack(u), state.q);
      });
    }
    list = list.slice();
    if (state.sort === 'name') {
      list.sort(function (a, b) {
        return String(a.n).localeCompare(String(b.n), 'tr');
      });
    } else if (state.sort === 'name-desc') {
      list.sort(function (a, b) {
        return String(b.n).localeCompare(String(a.n), 'tr');
      });
    } else if (state.sort === 'price-asc') {
      list.sort(function (a, b) {
        return parsePrice(a.p) - parsePrice(b.p);
      });
    } else if (state.sort === 'price-desc') {
      list.sort(function (a, b) {
        return parsePrice(b.p) - parsePrice(a.p);
      });
    } else if (window.EqDeptTips && window.EqDeptTips.sortProductsDefault) {
      list = window.EqDeptTips.sortProductsDefault(DEPT, list);
    }
    return list;
  }

  function poolForFacetCounts(exclude) {
    var list = state.all;
    if (state.activeTiles.length && exclude !== 'tile') {
      list = list.filter(function (u) {
        for (var ti = 0; ti < state.activeTiles.length; ti++) {
          var tile = findTile(state.activeTiles[ti]);
          if (tile && tileMatch(u, tile)) return true;
        }
        return false;
      });
    }
    if (state.brands.length && exclude !== 'brand') {
      list = list.filter(function (u) {
        return state.brands.indexOf(brandKey(u)) >= 0;
      });
    }
    if (state.olcu.length && exclude !== 'olcu' && window.EqOlcuFacets) {
      list = list.filter(function (u) {
        return window.EqOlcuFacets.hitMatchesAnyFacet(
          { name: u.n, n: u.n, category: u.c, raw: u.raw },
          state.olcu,
          DEPT,
        );
      });
    }
    if (state.kuvetGn.length && exclude !== 'kuvetGn' && window.EqKuvetGnFacets) {
      list = list.filter(function (u) {
        return window.EqKuvetGnFacets.hitMatchesAnyFacet(
          { name: u.n, n: u.n, category: u.c, raw: u.raw },
          state.kuvetGn,
        );
      });
    }
    if (state.buzdolapTip.length && exclude !== 'buzdolapTip' && window.EqBuzdolapFacets) {
      list = list.filter(function (u) {
        return window.EqBuzdolapFacets.hitMatchesAnyFacet(
          { name: u.n, n: u.n, category: u.c, raw: u.raw },
          state.buzdolapTip,
        );
      });
    }
    if (state.pisirmeTip.length && exclude !== 'pisirmeTip' && window.EqPisirmeFacets) {
      list = list.filter(function (u) {
        return window.EqPisirmeFacets.hitMatchesAnyFacet(
          { name: u.n, n: u.n, category: u.c, raw: u.raw },
          state.pisirmeTip,
        );
      });
    }
    if (state.kahveMakineTip.length && exclude !== 'kahveMakineTip' && window.EqKahveFacets) {
      list = list.filter(function (u) {
        return window.EqKahveFacets.hitMatchesAnyMakine(
          { name: u.n, n: u.n, category: u.c, brand: u.b, fb: u.fb, raw: u.raw },
          state.kahveMakineTip,
        );
      });
    }
    if (state.kahveGrup.length && exclude !== 'kahveGrup' && window.EqKahveFacets) {
      list = list.filter(function (u) {
        return window.EqKahveFacets.hitMatchesAnyGrup(
          { name: u.n, n: u.n, category: u.c, brand: u.b, fb: u.fb, raw: u.raw },
          state.kahveGrup,
        );
      });
    }
    if (state.komurluIzgaraGrup.length && exclude !== 'komurluIzgaraGrup' && window.EqKomurluIzgaraFacets) {
      list = list.filter(function (u) {
        return window.EqKomurluIzgaraFacets.hitMatchesAnyFacet(
          { name: u.n, n: u.n, category: u.c, raw: u.raw },
          state.komurluIzgaraGrup,
        );
      });
    }
    if (state.energy.length && exclude !== 'energy' && window.EqDeptCmFacets) {
      list = list.filter(function (u) {
        for (var ei = 0; ei < state.energy.length; ei++) {
          if (window.EqDeptCmFacets.matchEnergy(u, state.energy[ei])) return true;
        }
        return false;
      });
    }
    if (state.priceMin !== '' && exclude !== 'price') {
      var lo = Number(state.priceMin);
      list = list.filter(function (u) {
        return parsePrice(u.p) >= lo;
      });
    }
    if (state.priceMax !== '' && exclude !== 'price') {
      var hi = Number(state.priceMax);
      list = list.filter(function (u) {
        var n = parsePrice(u.p);
        return !n || n <= hi;
      });
    }
    if (state.q) {
      list = list.filter(function (u) {
        return matchSearchQuery(productSearchHaystack(u), state.q);
      });
    }
    return list;
  }

  function clearAllFilters() {
    state.activeTiles = [];
    state.brands = [];
    state.olcu = [];
    state.energy = [];
    state.kuvetGn = [];
    state.buzdolapTip = [];
    state.pisirmeTip = [];
    state.kahveMakineTip = [];
    state.kahveGrup = [];
    state.komurluIzgaraGrup = [];
    state.priceMin = '';
    state.priceMax = '';
    state.loadedCount = PAGE_SIZE;
    try {
      var inp = document.querySelector('.srch-input');
      if (inp) inp.value = '';
    } catch (_) {}
    state.q = '';
  }

  function renderSelectedChips() {
    if (!window.EqDeptCmFacets) return;
    var tiles = deptTiles();
    function onRemove(type, value) {
      if (type === 'tile') {
        state.activeTiles = state.activeTiles.filter(function (t) {
          return t !== value;
        });
      }
      else if (type === 'brand') state.brands = state.brands.filter(function (b) { return b !== value; });
      else if (type === 'olcu') state.olcu = state.olcu.filter(function (k) { return k !== value; });
      else if (type === 'energy') state.energy = state.energy.filter(function (e) { return e !== value; });
      else if (type === 'kuvetGn') state.kuvetGn = state.kuvetGn.filter(function (k) { return k !== value; });
      else if (type === 'buzdolapTip') state.buzdolapTip = state.buzdolapTip.filter(function (k) { return k !== value; });
      else if (type === 'pisirmeTip') state.pisirmeTip = state.pisirmeTip.filter(function (k) { return k !== value; });
      else if (type === 'kahveMakineTip') state.kahveMakineTip = state.kahveMakineTip.filter(function (k) { return k !== value; });
      else if (type === 'kahveGrup') state.kahveGrup = state.kahveGrup.filter(function (k) { return k !== value; });
      else if (type === 'komurluIzgaraGrup') state.komurluIzgaraGrup = state.komurluIzgaraGrup.filter(function (k) { return k !== value; });
      else if (type === 'priceMin') state.priceMin = '';
      else if (type === 'priceMax') state.priceMax = '';
      state.loadedCount = PAGE_SIZE;
      render();
    }
    var main = document.getElementById('eq-dept-cm-chips-main');
    if (main) window.EqDeptCmFacets.renderSelectedChips(main, state, tiles, tileMatch, onRemove);
    var asideChips = document.getElementById('eq-dept-cm-chips');
    if (asideChips) window.EqDeptCmFacets.renderSelectedChips(asideChips, state, tiles, tileMatch, onRemove);
  }

  function syncTipInUrl() {
    if (DEPT !== 'kuvetler') return;
    try {
      var u = new URL(location.href);
      if (state.activeTiles.length === 1) u.searchParams.set('tip', state.activeTiles[0]);
      else u.searchParams.delete('tip');
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (_) {}
  }

  function renderFacets() {
    var host = document.getElementById('eq-dept-plp-facets');
    if (!host || !state.ready || !window.EqDeptCmFacets) return;
    window.EqDeptCmFacets.mount(host, {
      dept: DEPT,
      allProducts: state.all,
      state: state,
      tiles: deptTiles(),
      tileMatch: tileMatch,
      getPoolForCounts: poolForFacetCounts,
      onChange: originalOnChange,
    });
    renderSelectedChips();
  }

  function plpCardBrand(u) {
    if (window.EqDeptCmFacets && typeof window.EqDeptCmFacets.plpCardBrandLabel === 'function') {
      return window.EqDeptCmFacets.plpCardBrandLabel(u);
    }
    var raw = u && u.raw;
    var b = String((u && u.b) || (raw && raw.brand) || '').trim();
    if (/öztiryakiler|oztiryakiler/i.test(lc(b))) return '';
    return b;
  }

  function renderProductCard(u, cardIndex) {
    var href = productUrl(u);
    var catalogRel =
      u.raw && u.raw.images && u.raw.images[0]
        ? String(u.raw.images[0]).replace(/\\/g, '/').replace(/^\//, '')
        : '';
    var rawImg = /^https?:\/\//i.test(catalogRel) ? '' : catalogRel || '';
    if (!rawImg && u.raw && u.raw.images && u.raw.images[0]) {
      rawImg = plpImgRawAttr(u.raw.images[0]) || '';
    }
    var oztiKod =
      u.raw && isOztiRow(u.raw) ? String(u.raw.sku || u.raw.model || u.raw.urun_kodu || '') : '';
    var pimakGorsel =
      u.raw && u.raw.pimak_gorsel ? String(u.raw.pimak_gorsel).trim() : '';
    var shopifyImg =
      u.raw && u.raw.shopify_image ? String(u.raw.shopify_image).trim() : '';
    var eager = typeof cardIndex === 'number' && cardIndex < 2;
    var img = u.img
      ? '<img src="' +
        esc(u.img) +
        '"' +
        (rawImg ? ' data-eq-img-raw="' + esc(rawImg) + '" data-eq-img-step="0"' : '') +
        (oztiKod ? ' data-eq-ozti-kod="' + esc(oztiKod) + '"' : '') +
        (pimakGorsel ? ' data-eq-pimak-gorsel="' + esc(pimakGorsel) + '"' : '') +
        (shopifyImg ? ' data-eq-shopify-img="' + esc(shopifyImg) + '"' : '') +
        (eager
          ? ' alt="" loading="eager" fetchpriority="high" decoding="async"'
          : ' alt="" loading="lazy" decoding="async"') +
        ' referrerpolicy="no-referrer" onerror="typeof __eqImgFail===\'function\'&&__eqImgFail(this)">'
      : '';
    var quote = isPlpQuoteUnit(u);
    var cartLabel = __plpT('plp.add_to_cart', 'SEPETE EKLE');
    var quoteLabel = __plpT('plp.request_quote', 'Teklif iste');
    var cartBtn = '';
    if (quote) {
      cartBtn =
        '<button type="button" class="eq-dept-plp-card__btn eq-dept-plp-card__btn--quote eq-dept-plp-card__btn--wa" data-eq-wa-msg="' +
        esc(plpQuoteWaMsg(u)) +
        '" data-eq-track="whatsapp_click" data-eq-track-source="plp_card" aria-label="' +
        esc(quoteLabel) +
        '">' +
        esc(quoteLabel) +
        '</button>';
    } else if (window.EqustoCart && typeof window.EqustoCart.cartAddButtonAttrs === 'function') {
      cartBtn =
        '<button class="eq-dept-plp-card__btn" ' +
        window.EqustoCart.cartAddButtonAttrs(u) +
        ' aria-label="' +
        esc(cartLabel) +
        '">' +
        cartLabel +
        '</button>';
    } else {
      cartBtn =
        '<button type="button" class="eq-dept-plp-card__btn">' + cartLabel + '</button>';
    }
    return (
      '<article class="eq-dept-plp-card' +
      (quote ? ' eq-dept-plp-card--quote' : '') +
      '">' +
      '<a class="eq-dept-plp-card__img" href="' +
      esc(href) +
      '">' +
      img +
      '</a>' +
      '<a class="eq-dept-plp-card__name" href="' +
      esc(href) +
      '">' +
      esc(displayProductName(u)) +
      '</a>' +
      (function () {
        var brandLab = plpCardBrand(u);
        return brandLab
          ? '<div class="eq-dept-plp-card__brand">' + esc(brandLab) + '</div>'
          : '';
      })() +
      (function () {
        if (!u.raw || !isElectroluxCatalogRow(u.raw)) return '';
        var kodLine = formatElectroluxKodLine(u.raw);
        return kodLine
          ? '<div class="eq-dept-plp-card__code">' + esc(kodLine) + '</div>'
          : '';
      })() +
      (function () {
        var dim = formatOlculerLine(u.raw);
        return dim ? '<div class="eq-dept-plp-card__dims">' + esc(dim) + '</div>' : '';
      })() +
      (u.p
        ? '<div class="eq-dept-plp-card__price' +
          (quote ? ' eq-dept-plp-card__price--quote' : '') +
          '">' +
          esc(formatPrice(null, u.raw)) +
          '</div>'
        : '') +
      (function () {
        var note = formatPriceNote(u.raw);
        return note ? '<div class="eq-dept-plp-card__price-note">' + esc(note) + '</div>' : '';
      })() +
      '<div class="eq-dept-plp-card__actions">' +
      cartBtn +
      '</div>' +
      '</article>'
    );
  }

  function renderLoadMore(list) {
    var host = document.getElementById('eq-dept-plp-pages');
    if (!host) return;
    var shown = Math.min(state.loadedCount, list.length);
    var remaining = list.length - shown;
    if (!list.length || remaining <= 0) {
      host.innerHTML = '';
      host.hidden = true;
      return;
    }
    host.hidden = false;
    host.className = 'eq-dept-plp-loadmore';
    host.setAttribute('aria-label', __plpT('plp.load_more_aria', 'Daha fazla ürün yükle'));
    host.innerHTML =
      '<button type="button" class="eq-dept-plp-loadmore__btn" id="eq-dept-plp-loadmore-btn">' +
      __plpT('plp.load_more', 'Daha fazla ürün yükle') +
      '<span class="eq-dept-plp-loadmore__meta">(' +
      remaining +
      ' ' + __plpT('plp.remaining', 'kaldı)') +
      '</span>' +
      '</button>';
    var btn = document.getElementById('eq-dept-plp-loadmore-btn');
    if (btn) {
      btn.addEventListener('click', function () {
        state.loadedCount = Math.min(state.loadedCount + PAGE_SIZE, list.length);
        renderGrid();
      });
    }
  }

  function renderGrid() {
    var grid = document.getElementById('eq-dept-plp-grid');
    var countEl = document.getElementById('eq-dept-plp-count');
    if (!grid) return;

    if (!state.ready) {
      grid.innerHTML = '<p class="eq-dept-plp-status">' + esc(__plpT('plp.loading_catalog', 'Katalog yükleniyor…')) + '</p>';
      if (countEl) countEl.textContent = '';
      return;
    }

    var list = filtered();
    try {
      window.__eqDeptPlpResultCount = list.length;
    } catch (_) {}
    if (state.loadedCount < PAGE_SIZE) state.loadedCount = PAGE_SIZE;
    if (state.loadedCount > list.length) state.loadedCount = list.length;
    var slice = list.slice(0, state.loadedCount);
    var shown = slice.length;

    if (countEl) {
      if (!list.length) {
        countEl.innerHTML = '';
      } else if (shown < list.length) {
        var ofLbl = __plpT('plp.showing_of', '{shown} / {total} ürün gösteriliyor.', {
          shown: shown,
          total: list.length,
        });
        countEl.innerHTML = ofLbl
          .replace(String(shown), '<strong>' + shown + '</strong>')
          .replace(String(list.length), '<strong>' + list.length + '</strong>');
      } else {
        var allLbl = __plpT('plp.showing_all', '{total} ürün görüntüleniyor.', { total: list.length });
        countEl.innerHTML = allLbl.replace(String(list.length), '<strong>' + list.length + '</strong>');
      }
    }
    var selWrap = document.getElementById('eq-dept-plp-selected');
    if (selWrap) {
      var hasChip =
        state.activeTiles.length ||
        state.brands.length ||
        state.olcu.length ||
        state.energy.length ||
        state.kuvetGn.length ||
        state.buzdolapTip.length ||
        state.pisirmeTip.length ||
        state.kahveMakineTip.length ||
        state.kahveGrup.length ||
        state.komurluIzgaraGrup.length ||
        state.priceMin !== '' ||
        state.priceMax !== '';
      selWrap.hidden = !hasChip;
    }

    if (!slice.length) {
      grid.innerHTML =
        '<p class="eq-dept-plp-empty">' + esc(__plpT('plp.empty_filter', 'Bu filtrelere uygun ürün bulunamadı.')) + '</p>';
    } else {
      grid.innerHTML = slice
        .map(function (u, i) {
          return renderProductCard(u, i);
        })
        .join('');
      if (typeof window.eqFixDataImagesInDom === 'function') window.eqFixDataImagesInDom(grid);
      try {
        if (window.EqustoProductTint && typeof window.EqustoProductTint.refreshPlp === 'function') {
          window.EqustoProductTint.refreshPlp(grid);
        } else {
          document.dispatchEvent(new CustomEvent('equsto:plp-grid-updated', { detail: { root: grid } }));
        }
      } catch (_) {}
    }

    renderLoadMore(list);
  }

  function normalizeUrlTip(tip) {
    if (!tip) return '';
    if (window.EqDeptTips && window.EqDeptTips.normalizeTipParam) {
      return window.EqDeptTips.normalizeTipParam(DEPT, tip) || tip;
    }
    return String(tip).replace(/_/g, '-');
  }

  function render() {
    state.loadedCount = PAGE_SIZE;
    renderGrid();
    var facets = renderFacets;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(facets);
    } else {
      setTimeout(facets, 0);
    }
  }

  function showError(msg) {
    var grid = document.getElementById('eq-dept-plp-grid');
    if (grid) {
      grid.innerHTML = '<p class="eq-dept-plp-status eq-dept-plp-status--err">' + esc(msg) + '</p>';
    }
  }

  function resolveMarkaFacetLabel(raw) {
    var label = String(raw || '').trim();
    if (!label) return '';
    try {
      if (typeof window.eqBrandFacetLabel === 'function') {
        var fromSlug = window.eqBrandFacetLabel(label);
        if (fromSlug) label = fromSlug;
      }
    } catch (_) {}
    if (!state.all || !state.all.length) return label;
    var want = label.toLocaleLowerCase('tr');
    var keys = {};
    state.all.forEach(function (u) {
      var k = brandKey(u);
      if (k) keys[k] = true;
    });
    if (keys[label]) return label;
    var hit = Object.keys(keys).filter(function (k) {
      return k.toLocaleLowerCase('tr') === want || k.toLocaleLowerCase('tr').indexOf(want) === 0;
    });
    if (hit.length === 1) return hit[0];
    if (hit.length > 1) {
      hit.sort(function (a, b) {
        return a.length - b.length;
      });
      return hit[0];
    }
    return label;
  }

  function applyUrlState() {
    try {
      var sp = new URLSearchParams(location.search);
      var markaRaw = sp.get('marka') || sp.get('brand');
      if (markaRaw) {
        var decodedMarka = decodeURIComponent(markaRaw);
        try {
          if (typeof window.eqBrandSlug === 'function' && typeof window.eqBrandPath === 'function') {
            var hubSlug = window.eqBrandSlug(decodedMarka) || decodedMarka;
            var hubPath = window.eqBrandPath(hubSlug);
            if (hubPath && /\/shop\/marka\//i.test(hubPath) && (location.pathname || '').indexOf('/shop/marka/') < 0) {
              location.replace(hubPath);
              return;
            }
          }
        } catch (_) {}
        var facet = resolveMarkaFacetLabel(decodedMarka);
        if (facet) state.brands = [facet];
      }
      var tip = normalizeUrlTip(sp.get('tip'));
      if (tip) {
        if (DEPT === 'kahve' && window.EqKahveFacets && window.EqKahveFacets.normalizeTipToMakine) {
          var makine = window.EqKahveFacets.normalizeTipToMakine(tip);
          if (makine) state.kahveMakineTip = [makine];
        } else if (findTile(tip)) {
          state.activeTiles = [tip];
        }
      }
      var grup = sp.get('grup');
      if (grup && DEPT === 'kahve' && window.EqKahveFacets) {
        var gNorm = String(grup).trim();
        if (gNorm && window.EqKahveFacets.GRUP_ORDER.indexOf(gNorm) >= 0) {
          state.kahveGrup = [gNorm];
        } else if (/^[1-4]$/.test(gNorm)) {
          state.kahveGrup = [gNorm + '-grup'];
        }
      }
      var q = sp.get('q');
      if (q != null && String(q).trim()) {
        if (DEPT === 'market-reyon') {
          var qTrim = String(q).trim();
          var seriesTip =
            window.EqDeptTips && typeof window.EqDeptTips.resolveCaglayanSeriesTip === 'function'
              ? window.EqDeptTips.resolveCaglayanSeriesTip(qTrim)
              : '';
          if (seriesTip && findTile(seriesTip)) {
            state.activeTiles = [seriesTip];
            try {
              var u = new URL(location.href);
              u.searchParams.delete('q');
              u.searchParams.set('tip', seriesTip);
              history.replaceState(null, '', u.pathname + u.search + u.hash);
            } catch (_) {}
            return;
          }
          state.q = qTrim;
          return;
        }
        var arama =
          typeof window.eqAramaUrl === 'function'
            ? window.eqAramaUrl(String(q).trim())
            : '/arama?q=' + encodeURIComponent(String(q).trim());
        if (arama) {
          location.replace(arama);
          return;
        }
      }
    } catch (_) {}
  }

  function finishLoad(out) {
    state.all = out;
    state.ready = true;
    applyUrlState();
    render();
  }

  var MARKET_REYON_JSON_V = '20261222-va-gizli';

  function fetchMarketReyonDeptJson() {
    return fetch('/data/dept/market-reyon.json?v=' + MARKET_REYON_JSON_V, {
      cache: 'default',
      headers: { Accept: 'application/json' },
    })
      .then(function (r) {
        if (!r.ok) throw new Error('market-reyon.json HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        if (!Array.isArray(data)) throw new Error('market-reyon.json geçersiz');
        return data;
      });
  }

  function loadMarketReyonCatalog() {
    var grid = document.getElementById('eq-dept-plp-grid');
    if (grid) grid.innerHTML = '<p class="eq-dept-plp-status">' + esc(__plpT('plp.loading_catalog', 'Katalog yükleniyor…')) + '</p>';

    var loadDept =
      window.EqMarketReyon && typeof window.EqMarketReyon.loadCatalog === 'function'
        ? window.EqMarketReyon.loadCatalog()
        : fetchMarketReyonDeptJson();

    loadDept
      .then(function (arr) {
        var out = [];
        var list = Array.isArray(arr) ? arr : [];
        for (var i = 0; i < list.length; i++) {
          var u = normalizeRow(list[i]);
          if (!skipItem(u)) out.push(u);
        }
        finishLoad(out);
      })
      .catch(function (e) {
        showError(
          __plpT('plp.market_error_dev', 'Servis & teşhir kataloğu yüklenemedi. npm run dev ile açın; /shop/market-reyonlari — ') +
            (e && e.message ? e.message : String(e))
        );
      });
  }

  function loadCatalog() {
    if (DEPT === 'market-reyon') {
      loadMarketReyonCatalog();
      return;
    }

    var grid = document.getElementById('eq-dept-plp-grid');
    if (grid) grid.innerHTML = '<p class="eq-dept-plp-status">' + esc(__plpT('plp.loading_products', 'Ürün listesi indiriliyor…')) + '</p>';

    function parseDeptText(text) {
      return new Promise(function (resolve, reject) {
        setTimeout(function () {
          try {
            var safe = String(text || '').replace(/\bNaN\b/g, 'null');
            resolve(JSON.parse(safe));
          } catch (e) {
            reject(e);
          }
        }, 0);
      });
    }

    function fetchDeptArray() {
      var catalogDept = DEPT === 'kuvetler' ? 'set-ustu-mutfak' : DEPT;
      var primary = fetch('/data/dept/' + catalogDept + '.json?v=' + CATALOG_V, {
        cache: 'default',
        headers: { Accept: 'application/json' },
      })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.text();
        })
        .then(parseDeptText)
        .then(function (data) {
          var rows = Array.isArray(data) ? data : data && data.items ? data.items : [];
          return visibleCatalogRows(rows);
        });

      /* /shop/dolap → /shop/tezgah; dolap.json ürünlerini tezgah PLP'ye ekle */
      if (DEPT !== 'tezgah') return primary;

      return primary.then(function (a) {
        return fetch('/data/dept/dolap.json?v=' + CATALOG_V, {
          cache: 'default',
          headers: { Accept: 'application/json' },
        })
          .then(function (r) {
            if (!r.ok) return [];
            return r.text().then(parseDeptText);
          })
          .then(function (data) {
            var b = visibleCatalogRows(Array.isArray(data) ? data : data && data.items ? data.items : []);
            if (!b.length) return a;
            var seen = {};
            var i;
            for (i = 0; i < a.length; i++) {
              var ka = String((a[i] && (a[i].id || a[i].sku)) || '').toLowerCase();
              if (ka) seen[ka] = 1;
            }
            var merged = a.slice();
            for (i = 0; i < b.length; i++) {
              var kb = String((b[i] && (b[i].id || b[i].sku)) || '').toLowerCase();
              if (kb && seen[kb]) continue;
              if (kb) seen[kb] = 1;
              merged.push(b[i]);
            }
            return merged;
          })
          .catch(function () {
            return a;
          });
      });
    }

    /* Fiyat + kur isteği katalog JSON'u ile PARALEL başlasın (eskiden JSON ayrıştırıldıktan sonra seri başlıyordu) */
    var pricesEarly = null;
    try {
      if (window.EqFiyatlarBridge && window.EqFiyatlarBridge.load) {
        pricesEarly = window.EqFiyatlarBridge.load();
        if (pricesEarly && pricesEarly.catch) pricesEarly.catch(function () {});
      }
    } catch (_) {}

    fetchDeptArray()
      .then(function (arr) {
        if (!arr.length) {
          throw new Error(
            'dept/' + (DEPT === 'kuvetler' ? 'set-ustu-mutfak' : DEPT) + '.json bos veya bulunamadi'
          );
        }
        return arr;
      })
      .then(function (arr) {
        var out = [];
        var i = 0;
        var CHUNK = DEPT === 'sogutma' ? 250 : 500;

        function step() {
          var end = Math.min(i + CHUNK, arr.length);
          for (; i < end; i++) {
            var u = normalizeRow(arr[i]);
            // Soğutma PLP: Blender / mikser ürünleri yanlışlıkla düşerse hariç tut.
            if (
              DEPT === 'sogutma' &&
              u &&
              (/\bblender\b/i.test(String(u.n || '')) || /\bmikser\b/i.test(String(u.n || '')))
            ) {
              continue;
            }
            if (!skipItem(u)) out.push(u);
          }
          if (grid && i < arr.length) {
            grid.innerHTML =
              '<p class="eq-dept-plp-status">' + esc(__plpT('plp.preparing_products', 'Ürünler hazırlanıyor…')) + ' ' +
              Math.round((100 * i) / arr.length) +
              '%</p>';
            setTimeout(step, 0);
          } else {
            function afterChunk() {
              if (window.EqFiyatlarBridge && window.EqFiyatlarBridge.load) {
                (pricesEarly || window.EqFiyatlarBridge.load())
                  .then(function () {
                    try {
                      window.EqFiyatlarBridge.applyToList(out);
                    } catch (_) {}
                    finishLoad(out);
                  })
                  .catch(function () {
                    finishLoad(out);
                  });
              } else {
                finishLoad(out);
              }
            }
            afterChunk();
          }
        }
        step();
      })
      .catch(function (e) {
        showError(
          __plpT('plp.catalog_error_dev', 'Katalog yüklenemedi. npm run dev:fresh ile açın; adres: /shop/{dept} — ', { dept: DEPT }) +
            (e && e.message ? e.message : String(e))
        );
      });
  }

  function bindSearch() {
    /* Üst arama: Meilisearch → /arama?q= (theme.js + eq-header-search.js). */
  }

  window.__eqDeptPlpSetSort = function (v) {
    state.sort = v || '';
    state.loadedCount = PAGE_SIZE;
    if (state.ready) render();
  };

  function bindMobileFilter() {
    /* Mobil filtre: eq-dept-plp-filter-mob.js sol drawer (CafeMarkt tarzı) */
  }

  function applyPageMeta() {
    var page = (window.EqDeptPlpPages && window.EqDeptPlpPages[DEPT]) || {};
    var title = page.title || '';
    var lead = page.lead || '';
    var h1 = document.querySelector('.eq-dept-plp-title');
    if (h1 && title && !h1.getAttribute('data-i18n')) h1.textContent = title;
    var leadEl = document.querySelector('.eq-dept-plp-lead');
    if (leadEl && lead && !leadEl.getAttribute('data-i18n')) leadEl.textContent = lead;
    var asideHd = document.querySelector('.eq-dept-plp-aside__hd');
    if (asideHd) {
      var titleEl = asideHd.querySelector('.eq-dept-plp-aside__title');
      if (titleEl) {
        titleEl.textContent = 'Filtreler';
      } else if (!asideHd.querySelector('.eq-dept-plp-aside__close')) {
        /* Başlık Filtreler kalsın; departman adı ile ezme */
        if (!asideHd.getAttribute('data-i18n') || asideHd.getAttribute('data-i18n') === 'plp.filters') {
          asideHd.setAttribute('data-i18n', 'plp.filters');
        }
      }
    }
    try {
      if (typeof window.eqI18nApply === 'function') window.eqI18nApply(document.querySelector('.eq-dept-plp-layout') || document);
    } catch (_) {}
  }

  function refreshAllPrices() {
    if (!state.ready || !state.all.length) return;
    for (var ki = 0; ki < state.all.length; ki++) {
      var src = state.all[ki].raw || state.all[ki];
      var nx = normalizeRow(src);
      if (window.EqFiyatlarBridge && window.EqFiyatlarBridge.applyToRow) {
        window.EqFiyatlarBridge.applyToRow(nx);
      }
      state.all[ki] = nx;
    }
    render();
  }

  document.addEventListener("equsto:kur-updated", refreshAllPrices);
  window.__eqDeptPlpRefreshPrices = refreshAllPrices;

  function loadDeptCover(cb) {
    fetch('/data/category-covers.json?v=' + CATALOG_V, { cache: 'no-store' })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (data) {
        if (data && data.byDept && data.byDept[DEPT]) {
          deptCoverImg = String(data.byDept[DEPT]).replace(/^\//, '');
        }
      })
      .catch(function () {})
      .finally(function () {
        if (typeof cb === 'function') cb();
      });
  }

  function whenI18nReady(fn) {
    function afterDict() {
      if (window.eqLang === 'en' && typeof window.eqLoadProductEnOverlay === 'function') {
        return window.eqLoadProductEnOverlay().then(fn);
      }
      return fn();
    }
    if (window.eqI18nReady && typeof window.eqI18nReady.then === 'function') {
      return window.eqI18nReady.then(afterDict);
    }
    try {
      if (typeof window.eqT === 'function') {
        var probe = window.eqT('plp.add_to_cart', null);
        if (probe && probe !== 'plp.add_to_cart') return Promise.resolve(afterDict());
      }
    } catch (_) {}
    return new Promise(function (resolve) {
      window.addEventListener(
        'equsto:i18n-ready',
        function () {
          resolve(afterDict());
        },
        { once: true }
      );
    });
  }

  function bindQuoteWaClicks() {
    if (window.__eqPlpQuoteWaBound) return;
    window.__eqPlpQuoteWaBound = true;
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var btn = t.closest('.eq-dept-plp-card__btn--wa');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      var text = btn.getAttribute('data-eq-wa-msg') || '';
      if (typeof window.equstoOpenWhatsAppWebWindow === 'function') {
        window.equstoOpenWhatsAppWebWindow(null, text);
      } else if (typeof window.equstoOpenWhatsApp === 'function') {
        window.equstoOpenWhatsApp(e);
      }
    });
  }

  function boot() {
    bindSearch();
    bindQuoteWaClicks();
    loadDeptCover(loadCatalog);
  }

  /** Expose state and helpers for mobile filter bottom sheet */
  window.__eqDeptPlpState = state;
  window.__eqDeptPlpRender = render;
  window.__eqDeptPlpClearFilters = clearAllFilters;
  window.__eqDeptPlpPoolForFacetCounts = poolForFacetCounts;
  window.DEPT = DEPT;
  window.tileMatch = tileMatch;
  window.findTile = findTile;
  window.normalizeEnergyIds = function (ids) {
    if (!Array.isArray(ids)) return [];
    var out = [];
    ids.forEach(function (id) {
      var x = id === 'gazli' ? 'dogalgaz' : id;
      if (x && out.indexOf(x) < 0) out.push(x);
    });
    return out;
  };

  /** Dispatch event when filters change for mobile badge sync */
  function notifyFilterChange() {
    document.dispatchEvent(new CustomEvent('equsto:plp-filters-changed'));
  }

  var originalOnChange = function (kind) {
    if (kind === 'clear') clearAllFilters();
    state.loadedCount = PAGE_SIZE;
    document.body.classList.remove('eq-dept-filter-open');
    syncTipInUrl();
    render();
    notifyFilterChange();
  };

  function start() {
    applyPageMeta();
    boot();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      whenI18nReady(start);
    });
  } else {
    whenI18nReady(start);
  }

  document.addEventListener('equsto:i18n-ready', function () {
    applyPageMeta();
    if (window.eqLang === 'en' && typeof window.eqLoadProductEnOverlay === 'function') {
      window.eqLoadProductEnOverlay().then(function () {
        if (state.ready) render();
      });
      return;
    }
    if (state.ready) render();
  });
})();
