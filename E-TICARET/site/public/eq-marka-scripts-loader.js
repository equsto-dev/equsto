/**
 * Marka PLP — scriptleri sırayla yükler (bootstrap → shell → boot).
 * Kilit: public/marka-plp-facets-KILIT.txt
 */
(function () {
  "use strict";

  var cur = document.currentScript;
  var v = "20261219-cart-add";
  var cacheM = "20261219-cart-add";
  if (cur && cur.src) {
    var m = cur.src.match(/[?&]v=([^&]+)/);
    if (m) v = decodeURIComponent(m[1]);
    var marks = cur.src.match(/[?&]m=([^&]+)/g);
    if (marks && marks.length) {
      cacheM = decodeURIComponent(marks[marks.length - 1].replace(/^[?&]m=/, ""));
    }
  }
  function scriptSrc(name) {
    return "/" + name + "?v=" + encodeURIComponent(v) + "&m=" + encodeURIComponent(cacheM);
  }

  var FILES = [
    "eq-price-display.js",
    "eq-display-terminology.js",
    "eq-shop-catalog-bootstrap.js",
    "eq-pisirme-facets.js",
    "eq-dept-cm-facets.js",
    "eq-filter-column.js",
    "eq-category-shell.js",
    "eq-marka-plp-facets.js",
    "eq-marka-plp-boot.js",
    "eq-dept-plp-filter-mob.js",
  ];

  var idx = 0;

  function loadNext() {
    if (idx >= FILES.length) return;
    var name = FILES[idx++];
    var s = document.createElement("script");
    s.src = scriptSrc(name);
    s.async = false;
    s.onload = loadNext;
    s.onerror = function () {
      console.warn("[eq-marka-loader] failed:", name);
      loadNext();
    };
    (document.head || document.body).appendChild(s);
  }

  function start() {
    if (!window.EqustoPriceDisplay) {
      var pd = document.createElement("script");
      pd.src = scriptSrc("eq-price-display.js");
      pd.async = false;
      pd.onload = start;
      pd.onerror = start;
      (document.head || document.body).appendChild(pd);
      return;
    }
    if (window.EqustoShopCatalog && window.EqCategoryShell) {
      if (!document.getElementById("eq-marka-plp-boot-js")) {
        var boot = document.createElement("script");
        boot.id = "eq-marka-plp-boot-js";
        boot.src = scriptSrc("eq-marka-plp-boot.js");
        boot.async = false;
        (document.head || document.body).appendChild(boot);
      }
      return;
    }
    loadNext();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
