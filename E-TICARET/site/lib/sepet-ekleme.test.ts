import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sepetEklenenSatirlar } from "./sepet-ekleme-diff";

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
