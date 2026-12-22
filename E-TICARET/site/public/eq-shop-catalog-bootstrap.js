/**
 * Ürün / marka / sepet — katalog yükleyici (EqustoShopCatalog).
 * PDP: /shop/{dept}/{slug} → yalnızca data/dept/{dept}.json (hızlı).
 * Tam liste: EqustoShopCatalog.loadMergedCatalog() → data/dept/*.json
 */
;(function () {
  "use strict";

  var CATALOG_V = "20261222-va-gizli";

  function isSiteHiddenProduct(row) {
    if (!row || typeof row !== "object") return false;
    if (row.site_gizli === true) return true;
    var brand = String(row.brand || "").trim().toLocaleLowerCase("tr");
    if (brand === "victoria arduino") return true;
    return String(row.id || "").toLowerCase().indexOf("victoria-arduino__") === 0;
  }
  var __fullMem = null;
  var __fullInflight = null;
  var __deptMem = Object.create(null);
  var __deptInflight = Object.create(null);

  var DEPT_IDS = [
    "pisirme",
    "sogutma",
    "kahve",
    "yikama",
    "hazirlik",
    "icecek",
    "tezgah",
    "dolap",
    "davlumbaz",
    "tasima",
    "araba",
    "istif",
    "set-ustu-mutfak",
    "market-reyon",
    "kuvetler",
    "servis",
  ];

  function mergeCatalogRows(parts) {
    var seen = Object.create(null);
    var out = [];
    (parts || []).forEach(function (arr) {
      (arr || []).forEach(function (row) {
        if (!row) return;
        var key = String(row.id || row.sku || row.model || row.name || "").trim();
        if (!key) return;
        if (seen[key]) return;
        seen[key] = 1;
        out.push(row);
      });
    });
    return out;
  }

  function urlDeptToCatalogDept(seg) {
    var d = String(seg || "").trim();
    if (d === "market-reyonlari") return "market-reyon";
    if (d === "kuvetler") return "set-ustu-mutfak";
    return d;
  }

  function parseProductPath() {
    try {
      var path = location.pathname || "";
      var m = path.match(/\/shop\/([^/]+)\/([^/?#]+)/i);
      if (!m) return null;
      return {
        dept: urlDeptToCatalogDept(decodeURIComponent(m[1])),
        urlDept: decodeURIComponent(m[1]),
        slug: decodeURIComponent(m[2]),
      };
    } catch (_) {
      return null;
    }
  }

  function cleanCatalogLine(line) {
    var text = String(line || "").replace(/\s+/g, " ").trim();
    if (!text) return "";
    if (text.charAt(0) === ":") text = text.slice(1).trim();
    if (!text || /^:?\s*(yok|-|n\/a|null)?$/i.test(text)) return "";
    return text;
  }

  function cleanCatalogRow(row) {
    if (!row || typeof row !== "object") return row;
    if (typeof row.specs === "string") {
      row.specs = row.specs
        .split(/\r?\n/)
        .map(cleanCatalogLine)
        .filter(Boolean)
        .join("\n");
    }
    if (Array.isArray(row.teknik_ozellikler)) {
      row.teknik_ozellikler = row.teknik_ozellikler.map(cleanCatalogLine).filter(Boolean);
    }
    return row;
  }

  function fetchDeptJson(dept) {
    dept = String(dept || "").trim();
    if (!dept) return Promise.reject(new Error("dept yok"));
    if (__deptMem[dept]) return Promise.resolve(__deptMem[dept]);
    if (__deptInflight[dept]) return __deptInflight[dept];

    var url = "/data/dept/" + encodeURIComponent(dept) + ".json?v=" + CATALOG_V;
    __deptInflight[dept] = fetch(url, {
      cache: "default",
      headers: { Accept: "application/json" },
    })
      .then(function (r) {
        if (!r.ok) throw new Error("dept " + dept + " HTTP " + r.status);
        return r.json();
      })
      .then(function (data) {
        if (!Array.isArray(data)) {
          throw new Error("dept " + dept + " geçersiz");
        }
        data = data.filter(function (row) {
          return !isSiteHiddenProduct(row);
        });
        data.forEach(cleanCatalogRow);
        __deptMem[dept] = data;
        return data;
      })
      .finally(function () {
        delete __deptInflight[dept];
      });

    return __deptInflight[dept];
  }

  /** Tüm departman JSON birleşimi (public ekipmanlar.json yok) */
  function loadMergedCatalog() {
    var jobs = [];
    DEPT_IDS.forEach(function (d) {
      jobs.push(
        fetchDeptJson(d).catch(function () {
          return [];
        })
      );
    });
    return Promise.all(jobs).then(mergeCatalogRows);
  }

  function loadFullCatalog() {
    if (__fullMem) return Promise.resolve(__fullMem);
    if (__fullInflight) return __fullInflight;

    __fullInflight = loadMergedCatalog()
      .then(function (data) {
        __fullMem = data;
        return data;
      })
      .finally(function () {
        __fullInflight = null;
      });
    return __fullInflight;
  }

  function loadForProductPage() {
    var parsed = parseProductPath();
    if (parsed && parsed.dept && DEPT_IDS.indexOf(parsed.dept) >= 0) {
      return fetchDeptJson(parsed.dept);
    }
    return loadFullCatalog();
  }

  function load() {
    return loadFullCatalog();
  }

  window.EqustoShopCatalog = {
    load: load,
    loadMergedCatalog: loadMergedCatalog,
    loadForProductPage: loadForProductPage,
    loadDept: fetchDeptJson,
    catalogVersion: CATALOG_V,
    clearCache: function () {
      __fullMem = null;
      __fullInflight = null;
      __deptMem = Object.create(null);
      __deptInflight = Object.create(null);
    },
  };
})();
