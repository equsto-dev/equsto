import { NextRequest } from "next/server";
import { assertAdminBearer } from "@/lib/auth";
import { adminErr, adminOk } from "@/lib/admin-response";
import { db } from "@/lib/db";
import { sepetSatirHref, sepetUrunLinkIndex, withSepetUrunLinks } from "@/lib/isletme/sepet-urun-link";
import { leadSepetFromItems } from "@/lib/lead-sepet";
import { acikSepetKim } from "@/lib/sepet-ekleme";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = assertAdminBearer(req);
  if (denied) return denied;

  try {
    const [eklemeler, carts, members] = await Promise.all([
      db.sepetEkleme.findMany({
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
      db.shopCart.findMany({
        orderBy: { updatedAt: "desc" },
        take: 300,
      }),
      db.shopMember.findMany({
        select: { email: true, name: true, telefon: true, cartItems: true, updatedAt: true },
      }),
    ]);

    const memberByEmail = new Map(
      members.map((m) => [
        m.email.trim().toLowerCase(),
        { ad: m.name, mail: m.email, tel: m.telefon },
      ]),
    );

    let linkIndex: Awaited<ReturnType<typeof sepetUrunLinkIndex>> | null = null;
    try {
      linkIndex = await sepetUrunLinkIndex();
    } catch (e) {
      console.error("[sepet-eklemeler] ürün linki", e);
    }

    const acik = carts
      .map((cart) => {
        const raw = leadSepetFromItems(cart.items);
        const sepet = linkIndex ? withSepetUrunLinks(raw, linkIndex) : raw;
        if (!sepet.length) return null;
        const email = cart.cartKey.startsWith("email:")
          ? cart.cartKey.slice("email:".length).trim().toLowerCase()
          : "";
        const member = email ? memberByEmail.get(email) : null;
        return {
          cartKey: cart.cartKey,
          kim: acikSepetKim(cart.cartKey, member),
          mail: member?.mail || email,
          tel: member?.tel || "",
          sepet,
          updated_at: cart.updatedAt.toISOString(),
        };
      })
      .filter((row): row is NonNullable<typeof row> => !!row);

    return adminOk({
      data: eklemeler.map((row) => {
        const raw = leadSepetFromItems(row.sepet);
        const sepet = linkIndex ? withSepetUrunLinks(raw, linkIndex) : raw;
        const href = linkIndex
          ? sepetSatirHref(linkIndex, {
              n: row.urunAd,
              b: row.marka,
              c: row.kod,
              href: sepet.find((it) => it.n === row.urunAd || (row.kod && it.c === row.kod))?.href,
            })
          : "";
        return {
          id: row.id,
          cartKey: row.cartKey,
          urun: row.urunAd,
          marka: row.marka,
          kod: row.kod,
          fiyat: row.fiyat,
          adet: row.adet,
          href,
          sepet,
          kim: row.uyeAd || row.uyeTel || row.uyeMail || "Ziyaretçi",
          mail: row.uyeMail,
          tel: row.uyeTel,
          created_at: row.createdAt.toISOString(),
        };
      }),
      acik,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Sepet kayıtları alınamadı";
    return adminErr(msg, 503);
  }
}
