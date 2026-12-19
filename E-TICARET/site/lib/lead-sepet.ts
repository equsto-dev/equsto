import { db } from "@/lib/db";
import { shopProductPath } from "@/lib/isletme/urun-href";
import { loadUnifiedShopCart } from "@/lib/member-auth";
import { normalizeShopCartItems, type ShopCartLine } from "@/lib/shop-cart";

export type LeadSepetSatir = {
  n: string;
  b: string;
  c: string;
  p: string;
  q: number;
  href?: string;
  quote?: boolean;
};

function digits(v: string): string {
  return String(v || "").replace(/\D/g, "");
}

function phoneTail(v: string): string {
  const d = digits(v);
  return d.length >= 10 ? d.slice(-10) : d;
}

export function leadSepetFromItems(raw: unknown): LeadSepetSatir[] {
  return normalizeShopCartItems(raw).map((it: ShopCartLine) => {
    const href = shopProductPath(it.href) || "";
    return {
      n: String(it.n || "").trim(),
      b: String(it.b || "").trim(),
      c: String(it.c || "").trim(),
      p: String(it.p || "").trim(),
      q: Math.max(1, Number(it.q) || 1),
      ...(href ? { href } : {}),
      quote: !!it.quote,
    };
  });
}

export function formatLeadSepet(items: LeadSepetSatir[]): string {
  if (!items.length) return "";
  return items
    .map((it, i) => {
      const qty = it.q > 1 ? ` (x${it.q})` : "";
      const bits = [it.n, it.b, it.c, it.p].filter(Boolean);
      const line = `${i + 1}. ${bits.join(" — ")}${qty}`;
      const path = shopProductPath(it.href);
      return path ? `${line}\n   https://equsto.com${path}` : line;
    })
    .join("\n");
}

async function cartForMember(email: string, memberId?: string | null): Promise<LeadSepetSatir[]> {
  const items = await loadUnifiedShopCart({
    memberEmail: email || null,
    memberId: memberId || null,
  });
  const fromMember = leadSepetFromItems(items);
  if (fromMember.length) return fromMember;
  if (!email) return [];
  const row = await db.shopCart.findUnique({ where: { cartKey: `email:${email}` } });
  return leadSepetFromItems(row?.items ?? []);
}

async function memberByMailOrPhone(mail: string, tel: string) {
  const email = mail.trim().toLowerCase();
  if (email) {
    const byMail = await db.shopMember.findUnique({ where: { email } });
    if (byMail) return byMail;
  }
  const tail = phoneTail(tel);
  if (tail.length < 10) return null;
  const rows = await db.shopMember.findMany({
    where: { telefon: { not: "" } },
    select: { id: true, email: true, telefon: true, cartItems: true },
    take: 4000,
  });
  return rows.find((m) => phoneTail(m.telefon) === tail) || null;
}

async function sepetFromRecentLead(mail: string, tel: string): Promise<LeadSepetSatir[]> {
  const email = mail.trim().toLowerCase();
  const tail = phoneTail(tel);
  if (!email && tail.length < 10) return [];
  const rows = await db.musteri.findMany({
    orderBy: { createdAt: "desc" },
    take: 800,
    select: { mail: true, tel: true, sepet: true },
  });
  for (const row of rows) {
    const items = leadSepetFromItems(row.sepet);
    if (!items.length) continue;
    const rowMail = String(row.mail || "")
      .trim()
      .toLowerCase();
    if (email && rowMail && rowMail === email) return items;
    if (tail.length >= 10 && phoneTail(row.tel) === tail) return items;
  }
  return [];
}

/** Mesaj kaydı için sepet: istemci anlık görüntüsü, yoksa sunucu sepeti. */
export async function resolveLeadSepet(opts: {
  mail?: string | null;
  tel?: string | null;
  memberId?: string | null;
  syncToken?: string | null;
  clientItems?: unknown;
}): Promise<LeadSepetSatir[]> {
  const mail = String(opts.mail || "")
    .trim()
    .toLowerCase();
  const tel = String(opts.tel || "").trim();
  const syncToken = String(opts.syncToken || "").trim();

  const fromClient = leadSepetFromItems(opts.clientItems);
  if (fromClient.length) return fromClient;

  if (opts.memberId || mail) {
    const direct = await cartForMember(mail, opts.memberId);
    if (direct.length) return direct;
  }

  const member = await memberByMailOrPhone(mail, tel);
  if (member) {
    const fromMember = leadSepetFromItems(member.cartItems);
    if (fromMember.length) return fromMember;
    const keyed = await cartForMember(member.email, member.id);
    if (keyed.length) return keyed;
  }

  if (syncToken) {
    const guest = await loadUnifiedShopCart({ syncToken });
    const fromGuest = leadSepetFromItems(guest);
    if (fromGuest.length) return fromGuest;
  }

  return sepetFromRecentLead(mail, tel);
}

/** Eski mesajlar için e-posta / telefon ile güncel sepet. */
export async function liveSepetIndex(): Promise<{
  byEmail: Map<string, LeadSepetSatir[]>;
  byPhone: Map<string, LeadSepetSatir[]>;
}> {
  const byEmail = new Map<string, LeadSepetSatir[]>();
  const byPhone = new Map<string, LeadSepetSatir[]>();
  const members = await db.shopMember.findMany({
    select: { id: true, email: true, telefon: true, cartItems: true },
  });
  const emailKeys = members.map((m) => `email:${m.email.trim().toLowerCase()}`);
  const carts = emailKeys.length
    ? await db.shopCart.findMany({ where: { cartKey: { in: emailKeys } } })
    : [];
  const cartByKey = new Map(carts.map((c) => [c.cartKey, c.items]));

  for (const m of members) {
    const email = m.email.trim().toLowerCase();
    const fromMember = leadSepetFromItems(m.cartItems);
    const fromKey = leadSepetFromItems(cartByKey.get(`email:${email}`) ?? []);
    const items = fromMember.length ? fromMember : fromKey;
    if (!items.length) continue;
    if (email) byEmail.set(email, items);
    const tail = phoneTail(m.telefon);
    if (tail.length >= 10) byPhone.set(tail, items);
  }
  return { byEmail, byPhone };
}

export function liveSepetForLead(
  index: Awaited<ReturnType<typeof liveSepetIndex>>,
  mail: string | null | undefined,
  tel: string | null | undefined,
): LeadSepetSatir[] {
  const email = String(mail || "")
    .trim()
    .toLowerCase();
  if (email && index.byEmail.has(email)) return index.byEmail.get(email) || [];
  const tail = phoneTail(String(tel || ""));
  if (tail.length >= 10 && index.byPhone.has(tail)) return index.byPhone.get(tail) || [];
  return [];
}
