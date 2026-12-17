import type { Siparis } from "@/lib/prisma";
import { db } from "@/lib/db";
import { createSiparis, siparisToAdmin, type SiparisAdminRow } from "@/lib/siparis";

const REUSE_WINDOW_MS = 30 * 60 * 1000;

/** Havale siparişinde çift kaydı kes: aynı istek_id veya aynı sepet imzası. */
export async function createOrReuseHavaleSiparis(
  body: Record<string, unknown>,
): Promise<{ siparis: SiparisAdminRow; reused: boolean }> {
  const istekId = String(body.istek_id || "").trim().slice(0, 80);
  const since = new Date(Date.now() - REUSE_WINDOW_MS);
  const fp = havaleCartFingerprint(body);

  const claimed = await db.$transaction(async (tx) => {
    if (istekId) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`eqhv:${istekId}`}))`;
      const byIstek = await tx.siparis.findFirst({
        where: {
          odemeDurum: "yok",
          durum: { in: ["beklemede", "hazirlaniyor"] },
          createdAt: { gte: since },
          payload: { path: ["istek_id"], equals: istekId },
        },
        orderBy: { createdAt: "desc" },
      });
      if (byIstek) return { siparis: byIstek, reused: true as const };
    }

    if (fp.lockKey) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${fp.lockKey}))`;
      const recent = await tx.siparis.findMany({
        where: {
          odemeDurum: "yok",
          durum: { in: ["beklemede", "hazirlaniyor"] },
          createdAt: { gte: since },
          musteriTel: { contains: fp.telTail },
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      });
      for (const row of recent) {
        if (matchesHavaleFingerprint(row, fp)) {
          return { siparis: row, reused: true as const };
        }
      }
    }

    const created = await createSiparis(body, {
      client: tx,
      odemeDurum: "yok",
    });
    const siparis = await tx.siparis.findUniqueOrThrow({ where: { id: created.id } });
    return { siparis, reused: false as const };
  });

  return {
    siparis: siparisToAdmin(claimed.siparis),
    reused: claimed.reused,
  };
}

export type HavaleCartFingerprint = {
  lockKey: string;
  telDigits: string;
  telTail: string;
  totalTl: number;
  cartSig: string;
};

export function havaleCartFingerprint(body: Record<string, unknown>): HavaleCartFingerprint {
  const musteri =
    body.musteri && typeof body.musteri === "object"
      ? (body.musteri as Record<string, unknown>)
      : {};
  const telDigits = onlyDigits(
    String(musteri.telefon ?? body.telefon ?? body.musteri_tel ?? ""),
  );
  const telTail = telDigits.length >= 10 ? telDigits.slice(-10) : telDigits;
  const totalTl = Math.round((Number(body.toplam_tl ?? 0) || 0) * 100) / 100;
  const cartSig = cartSignature(body.kalemler);
  const lockKey =
    telTail && totalTl > 0 && cartSig
      ? `eqhvfp:${telTail}:${totalTl}:${cartSig}`
      : "";
  return { lockKey, telDigits, telTail, totalTl, cartSig };
}

export function matchesHavaleFingerprint(
  row: Siparis,
  fp: HavaleCartFingerprint,
): boolean {
  if (!fp.lockKey) return false;
  const rowTel = onlyDigits(row.musteriTel || "");
  const rowTail = rowTel.length >= 10 ? rowTel.slice(-10) : rowTel;
  if (!fp.telTail || rowTail !== fp.telTail) return false;
  const rowTotal = Math.round(Number(row.toplamTl) * 100) / 100;
  if (Math.abs(rowTotal - fp.totalTl) > 0.05) return false;
  const payload =
    row.payload && typeof row.payload === "object"
      ? (row.payload as Record<string, unknown>)
      : {};
  const rowSig = cartSignature(payload.kalemler ?? row.kalemler);
  return rowSig === fp.cartSig;
}

function cartSignature(kalemler: unknown): string {
  if (!Array.isArray(kalemler) || !kalemler.length) return "";
  const lines = kalemler.map((raw) => {
    const k =
      raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const sku = String(k.sku || "").trim().toLowerCase();
    const ad = String(k.ad || k.name || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
    const adet = Number(k.adet ?? k.qty ?? 1) || 1;
    const birim = Math.round((Number(k.birim_fiyat_tl ?? k.price ?? 0) || 0) * 100);
    return `${sku}|${ad}|${adet}|${birim}`;
  });
  lines.sort();
  return lines.join(";");
}

function onlyDigits(s: string): string {
  return String(s || "").replace(/\D+/g, "");
}
