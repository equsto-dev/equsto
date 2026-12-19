import { db } from "@/lib/db";
import { linkLeadSepet } from "@/lib/isletme/sepet-urun-link";
import { formatLeadSepet, leadSepetFromItems, type LeadSepetSatir } from "@/lib/lead-sepet";
import { sendInstantAlert } from "@/lib/notify";
import { checkRateLimit } from "@/lib/rate-limit";
import { sepetEklenenSatirlar } from "@/lib/sepet-ekleme-diff";
import { normalizeShopCartItems, shopCartItemsToJson, type ShopCartLine } from "@/lib/shop-cart";

export { sepetEklenenSatirlar };

export type SepetEkleyen = {
  ad: string;
  mail: string;
  tel: string;
};

function kim(ekleyen: SepetEkleyen): string {
  return ekleyen.ad || ekleyen.tel || ekleyen.mail || "Ziyaretçi";
}

export async function recordSepetEklemeleri(opts: {
  cartKey: string;
  before: unknown;
  after: unknown;
  ekleyen?: Partial<SepetEkleyen> | null;
}): Promise<ShopCartLine[]> {
  const added = sepetEklenenSatirlar(opts.before, opts.after);
  if (!added.length) return [];
  const ekleyen: SepetEkleyen = {
    ad: String(opts.ekleyen?.ad || "").trim(),
    mail: String(opts.ekleyen?.mail || "").trim(),
    tel: String(opts.ekleyen?.tel || "").trim(),
  };
  const linked = await linkLeadSepet(leadSepetFromItems(opts.after));
  const sepet = shopCartItemsToJson(linked);
  await db.sepetEkleme.createMany({
    data: added.map((it) => ({
      cartKey: opts.cartKey,
      urunAd: String(it.n || "").trim(),
      marka: String(it.b || "").trim(),
      kod: String(it.c || "").trim(),
      fiyat: String(it.p || "").trim(),
      adet: Math.max(1, it.q ?? 1),
      sepet,
      uyeAd: ekleyen.ad,
      uyeMail: ekleyen.mail,
      uyeTel: ekleyen.tel,
    })),
  });
  return added;
}

export async function notifySepetEklemeleri(opts: {
  cartKey: string;
  added: ShopCartLine[];
  after: unknown;
  ekleyen?: Partial<SepetEkleyen> | null;
}): Promise<void> {
  if (!opts.added.length) return;
  const rl = checkRateLimit(`sepet-notify:${opts.cartKey}`, 40, 60 * 60 * 1000);
  if (!rl.ok) return;
  const ekleyen: SepetEkleyen = {
    ad: String(opts.ekleyen?.ad || "").trim(),
    mail: String(opts.ekleyen?.mail || "").trim(),
    tel: String(opts.ekleyen?.tel || "").trim(),
  };
  const eklenen = formatLeadSepet(await linkLeadSepet(leadSepetFromItems(opts.added)));
  const sepet = formatLeadSepet(await linkLeadSepet(leadSepetFromItems(opts.after)));
  const body = [
    `Kim: ${kim(ekleyen)}`,
    ekleyen.tel ? `Tel: ${ekleyen.tel}` : "",
    ekleyen.mail ? `E-posta: ${ekleyen.mail}` : "",
    eklenen ? `Eklenen:\n${eklenen}` : "",
    sepet ? `Sepet:\n${sepet}` : "",
    "Panel: https://equsto.com/yonetim/isletme?tab=sepetler",
  ]
    .filter(Boolean)
    .join("\n");
  await sendInstantAlert("Equsto — sepete eklendi", body);
}

export function acikSepetKim(cartKey: string, member?: SepetEkleyen | null): string {
  if (member?.ad || member?.mail || member?.tel) return kim(member);
  if (cartKey.startsWith("email:")) return cartKey.slice("email:".length);
  return "Ziyaretçi";
}

export function sepetOzet(items: LeadSepetSatir[]): string {
  return formatLeadSepet(items);
}
