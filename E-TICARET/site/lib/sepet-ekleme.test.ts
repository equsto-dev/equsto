import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sepetEklenenSatirlar } from "./sepet-ekleme-diff";
import { formatLeadSepet } from "./lead-sepet";
import { normalizeShopCartLine } from "./shop-cart";
import { sepetSatirHref, type SepetUrunLinkIndex } from "./isletme/sepet-urun-link";

describe("sepetEklenenSatirlar", () => {
  it("returns only the newly added quantity", () => {
    const before = [{ n: "Fritöz", b: "Vosco", c: "V.6L", p: "6895", q: 1 }];
    const after = [
      { n: "Fritöz", b: "Vosco", c: "V.6L", p: "6895", q: 2 },
      { n: "Fırın", b: "Vosco", c: "VSC", p: "100", q: 1 },
    ];
    const added = sepetEklenenSatirlar(before, after);
    assert.equal(added.length, 2);
    assert.equal(added.find((x) => x.c === "V.6L")?.q, 1);
    assert.equal(added.find((x) => x.c === "VSC")?.n, "Fırın");
  });

  it("returns nothing when the cart is unchanged", () => {
    const cart = [{ n: "Fritöz", b: "Vosco", c: "V.6L", q: 1 }];
    assert.equal(sepetEklenenSatirlar(cart, cart).length, 0);
  });
});

describe("sepet ürün linki", () => {
  it("keeps a storefront product path on the cart line", () => {
    const line = normalizeShopCartLine({
      n: "Vosco V-6L Tek Hazneli Fritöz, 6 L, Elektrikli",
      b: "Vosco",
      c: "V.6L",
      href: "https://equsto.com/shop/pisirme/v-6l",
      q: 1,
    });
    assert.equal(line?.href, "/shop/pisirme/v-6l");
  });

  it("resolves the product page from name and brand", () => {
    const index: SepetUrunLinkIndex = {
      byNameBrand: new Map([["vosco v 6l tek hazneli fritoz 6 l elektrikli|vosco", "/shop/pisirme/v-6l"]]),
      byName: new Map([["vosco v 6l tek hazneli fritoz 6 l elektrikli", "/shop/pisirme/v-6l"]]),
      byCode: new Map([["v6l", "/shop/pisirme/v-6l"]]),
    };
    assert.equal(
      sepetSatirHref(index, {
        n: "Vosco V-6L Tek Hazneli Fritöz, 6 L, Elektrikli",
        b: "Vosco",
        c: "urunlerimiz",
      }),
      "/shop/pisirme/v-6l",
    );
  });

  it("puts the product url in the cart text", () => {
    const text = formatLeadSepet([
      {
        n: "Vosco V-6L Tek Hazneli Fritöz, 6 L, Elektrikli",
        b: "Vosco",
        c: "V.6L",
        p: "6895",
        q: 1,
        href: "/shop/pisirme/v-6l",
      },
    ]);
    assert.match(text, /https:\/\/equsto.com\/shop\/pisirme\/v-6l/);
  });
});
