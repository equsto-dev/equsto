import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  havaleCartFingerprint,
  matchesHavaleFingerprint,
} from "./havale-siparis";
import type { Siparis } from "@/lib/prisma";

function fakeRow(partial: {
  musteriTel: string;
  toplamTl: number;
  kalemler?: unknown;
  payload?: Record<string, unknown>;
}): Siparis {
  return {
    id: "x",
    siparisNo: "EQ-20261217-1111",
    musteriAd: "Test",
    musteriMail: "",
    not: null,
    kalemler: partial.kalemler ?? [],
    toplamKalem: 1,
    toplamAdet: 1,
    toplamTl: partial.toplamTl,
    durum: "beklemede",
    kaynak: "web-sepet",
    kuponKod: null,
    indirimTl: null,
    musteriId: null,
    payload: partial.payload ?? {},
    odemeDurum: "yok",
    odemeGateway: null,
    odemePaymentId: null,
    odemePaidTl: null,
    odemePayload: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    musteriTel: partial.musteriTel,
  } as unknown as Siparis;
}

describe("havaleCartFingerprint", () => {
  it("same cart and phone share lock key", () => {
    const body = {
      musteri: { telefon: "0532 111 22 33" },
      toplam_tl: 10760,
      kalemler: [
        { sku: "A1", ad: "Ürün A", adet: 1, birim_fiyat_tl: 5000 },
        { sku: "B2", ad: "Ürün B", adet: 2, birim_fiyat_tl: 2880 },
      ],
    };
    const a = havaleCartFingerprint(body);
    const b = havaleCartFingerprint({
      ...body,
      musteri: { telefon: "+90 (532) 111-2233" },
      istek_id: "ck_other",
    });
    assert.equal(a.lockKey, b.lockKey);
    assert.ok(a.lockKey.startsWith("eqhvfp:"));
  });

  it("different items get different lock keys", () => {
    const base = {
      musteri: { telefon: "05321112233" },
      toplam_tl: 1000,
      kalemler: [{ sku: "A1", ad: "Ürün A", adet: 1, birim_fiyat_tl: 1000 }],
    };
    const a = havaleCartFingerprint(base);
    const b = havaleCartFingerprint({
      ...base,
      kalemler: [{ sku: "A1", ad: "Ürün A", adet: 2, birim_fiyat_tl: 1000 }],
      toplam_tl: 2000,
    });
    assert.notEqual(a.lockKey, b.lockKey);
  });
});

describe("matchesHavaleFingerprint", () => {
  it("matches prior siparis with same cart signature", () => {
    const body = {
      musteri: { telefon: "05321112233" },
      toplam_tl: 10760,
      kalemler: [{ sku: "X", ad: "Mikser", adet: 1, birim_fiyat_tl: 10760 }],
    };
    const fp = havaleCartFingerprint(body);
    const row = fakeRow({
      musteriTel: "0532 111 22 33",
      toplamTl: 10760,
      kalemler: body.kalemler,
      payload: body,
    });
    assert.equal(matchesHavaleFingerprint(row, fp), true);
  });

  it("rejects different total", () => {
    const body = {
      musteri: { telefon: "05321112233" },
      toplam_tl: 10760,
      kalemler: [{ sku: "X", ad: "Mikser", adet: 1, birim_fiyat_tl: 10760 }],
    };
    const fp = havaleCartFingerprint(body);
    const row = fakeRow({
      musteriTel: "05321112233",
      toplamTl: 9999,
      payload: body,
      kalemler: body.kalemler,
    });
    assert.equal(matchesHavaleFingerprint(row, fp), false);
  });
});
