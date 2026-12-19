import { NextRequest } from "next/server";
import { assertAdminBearer } from "@/lib/auth";
import { adminErr, adminOk } from "@/lib/admin-response";
import { db } from "@/lib/db";
import {
  musteriToAdmin,
  normalizeAdminMusteriPayload,
  normalizeMusteriPayload,
  validatePublicMusteriPayload,
} from "@/lib/musteri";
import {
  notifyCustomerLeadAck,
  notifyNewLead,
  notifyWhatsAppModalLead,
} from "@/lib/notify";
import {
  requireMemberSession,
  requireValidTrMemberPhone,
  getMemberIdByToken,
  readBearerToken,
  readTokenFromBody,
  type MemberSessionPayload,
} from "@/lib/member-auth";
import { appendWaChatMessage, normalizeChatPhone } from "@/lib/wa-chat";
import { checkRateLimit, clientIpFromRequest } from "@/lib/rate-limit";
import { sameSiteBrowserError } from "@/lib/same-site";
import {
  leadSepetFromItems,
  liveSepetForLead,
  liveSepetIndex,
  resolveLeadSepet,
} from "@/lib/lead-sepet";
import { linkLeadSepet, sepetUrunLinkIndex, withSepetUrunLinks } from "@/lib/isletme/sepet-urun-link";
import { shopCartItemsToJson } from "@/lib/shop-cart";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id?: string[] }> };

async function resolveId(ctx: Ctx): Promise<string | null> {
  const { id } = await ctx.params;
  if (!id?.length) return null;
  return id.join("/");
}

const DEFAULT_WHATSAPP =
  process.env.EQUSTO_WHATSAPP_E164?.trim() || "905326840152";

export async function GET(req: NextRequest, ctx: Ctx) {
  const segment = await resolveId(ctx);
  if (req.nextUrl.searchParams.get("whatsapp") === "1") {
    return adminOk({
      phone: DEFAULT_WHATSAPP,
      e164: DEFAULT_WHATSAPP,
      prefill: "Merhaba, equsto.com üzerinden yazıyorum.",
      label: "EQUSTO WhatsApp",
    });
  }

  if (segment) {
    return adminErr("Tek müşteri GET desteklenmiyor", 405);
  }

  const denied = assertAdminBearer(req);
  if (denied) return denied;

  try {
    const rows = await db.musteri.findMany({
      orderBy: { createdAt: "desc" },
      take: 5000,
    });
    let live: Awaited<ReturnType<typeof liveSepetIndex>> | null = null;
    try {
      live = await liveSepetIndex();
    } catch (e) {
      console.error("[musteriler] canlı sepet", e);
    }
    const storedByPhone = new Map<string, ReturnType<typeof leadSepetFromItems>>();
    const storedByMail = new Map<string, ReturnType<typeof leadSepetFromItems>>();
    for (const row of rows) {
      const items = leadSepetFromItems(row.sepet);
      if (!items.length) continue;
      const mail = String(row.mail || "")
        .trim()
        .toLowerCase();
      const tail = String(row.tel || "").replace(/\D/g, "").slice(-10);
      if (mail && !storedByMail.has(mail)) storedByMail.set(mail, items);
      if (tail.length >= 10 && !storedByPhone.has(tail)) storedByPhone.set(tail, items);
    }
    const data = rows.map((row) => {
      const admin = musteriToAdmin(row);
      if (admin.sepet.length) return admin;
      const mail = String(row.mail || "")
        .trim()
        .toLowerCase();
      const tail = String(row.tel || "").replace(/\D/g, "").slice(-10);
      const fromLead =
        (mail && storedByMail.get(mail)) ||
        (tail.length >= 10 ? storedByPhone.get(tail) : undefined) ||
        [];
      if (fromLead.length) {
        return { ...admin, sepet: fromLead, sepet_kaynak: "guncel" as const };
      }
      if (!live) return admin;
      const current = liveSepetForLead(live, row.mail, row.tel);
      if (!current.length) return admin;
      return { ...admin, sepet: current, sepet_kaynak: "guncel" as const };
    });
    let linked = data;
    try {
      const index = await sepetUrunLinkIndex();
      linked = data.map((row) => ({ ...row, sepet: withSepetUrunLinks(row.sepet, index) }));
    } catch (e) {
      console.error("[musteriler] sepet link", e);
    }
    return adminOk({ data: linked, count: linked.length });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Liste alınamadı";
    return adminErr(msg, 503);
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const segment = await resolveId(ctx);
  if (segment) return adminErr("POST yalnızca /api/musteriler", 400);

  // Y4: public lead spam koruması — IP başına 15 dk / 8 kayıt
  const ip = clientIpFromRequest(req);
  const rl = checkRateLimit(`musteri-post:${ip}`, 8, 15 * 60 * 1000);
  if (!rl.ok) {
    return adminErr(`Çok fazla istek. ${rl.retryAfterSec} sn sonra tekrar deneyin.`, 429);
  }
  const originErr = sameSiteBrowserError(req);
  if (originErr) return adminErr(originErr, 403);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const kaynak = String(body.kaynak ?? "").trim();
  let memberSession: { session: MemberSessionPayload } | null = null;
  if (kaynak === "whatsapp-modal") {
    // Üye oturumu tercihli; yoksa misafir — geçerli cep ile lead
    const check = await requireMemberSession(req, body);
    if (!(check instanceof Response)) memberSession = check;
  }
  const data = normalizeMusteriPayload(body);
  if (memberSession) {
    const u = memberSession.session.user;
    // Üye oturumu — gönderen bilgisi WA/Telegram bildiriminde eksik kalmasın
    if (u.telefon?.trim()) data.tel = u.telefon.trim();
    if (u.email?.trim()) data.mail = u.email.trim();
    if (u.name?.trim()) data.yetkili = u.name.trim();
  }
  const syncToken =
    String(body.syncToken ?? "").trim() ||
    req.cookies.get("equsto_cart_sync")?.value ||
    "";
  let sepet = leadSepetFromItems([]);
  try {
    const memberId = memberSession
      ? await getMemberIdByToken(readBearerToken(req) || readTokenFromBody(body) || "")
      : null;
    sepet = await resolveLeadSepet({
      mail: data.mail,
      tel: data.tel,
      memberId,
      syncToken,
      clientItems: body.sepet,
    });
  } catch (e) {
    console.error("[musteriler] sepet", e);
    sepet = leadSepetFromItems(body.sepet);
  }
  try {
    sepet = await linkLeadSepet(sepet);
  } catch (e) {
    console.error("[musteriler] sepet link", e);
  }
  if (kaynak === "whatsapp-modal" && !memberSession) {
    try {
      data.tel = requireValidTrMemberPhone(data.tel || "");
    } catch (e) {
      const msg =
        e instanceof Error ? e.message : "Geçerli bir cep telefonu girin";
      return adminErr(msg, 400);
    }
    if (!String(data.mesaj || "").trim()) {
      return adminErr("Mesaj gerekli", 400);
    }
  }
  const err = validatePublicMusteriPayload(data);
  if (err) return adminErr(err, 400);

  try {
    const row = await db.musteri.create({
      data: { ...data, sepet: shopCartItemsToJson(sepet) },
    });
    if (kaynak === "whatsapp-modal") {
      void notifyWhatsAppModalLead(row).catch((e) => {
        console.error("[notify] whatsapp-modal", e);
      });
    } else {
      void notifyNewLead(row).catch((e) => {
        console.error("[notify] lead", e);
      });
    }
    if (kaynak === "whatsapp-modal") {
      void notifyCustomerLeadAck(row).catch((e) => {
        console.error("[notify] customer wa ack", e);
      });
      const chatPhone = normalizeChatPhone(data.tel || "");
      const chatBody = String(data.mesaj || data.not || "").trim();
      if (chatPhone && chatBody) {
        const tok =
          readBearerToken(req) || readTokenFromBody(body) || "";
        const memberId = tok ? await getMemberIdByToken(tok) : null;
        void appendWaChatMessage({
          phone: chatPhone,
          role: "user",
          body: chatBody,
          memberId,
        }).catch((e) => console.error("[wa-chat] modal user", e));
      }
    }
    return adminOk({ data: musteriToAdmin(row) }, 201);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Kayıt başarısız";
    return adminErr(`Müşteri kaydı yapılamadı: ${msg}`, 503);
  }
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const denied = assertAdminBearer(req);
  if (denied) return denied;

  const id = await resolveId(ctx);
  if (!id) return adminErr("Müşteri id gerekli", 400);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const data = normalizeAdminMusteriPayload(body);
  if (!data.firma && !data.yetkili) {
    return adminErr("Firma veya yetkili adı zorunlu", 400);
  }

  try {
    const row = await db.musteri.update({ where: { id }, data });
    return adminOk({ data: musteriToAdmin(row) });
  } catch {
    return adminErr("Müşteri bulunamadı", 404);
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const denied = assertAdminBearer(req);
  if (denied) return denied;

  const id = await resolveId(ctx);
  if (!id) return adminErr("Müşteri id gerekli", 400);

  try {
    await db.musteri.delete({ where: { id } });
    return adminOk({ deleted: id });
  } catch {
    return adminErr("Müşteri bulunamadı", 404);
  }
}
