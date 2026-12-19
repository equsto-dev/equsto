import type { Musteri, Siparis } from "@/lib/prisma";
import { formatLeadSepet, leadSepetFromItems } from "@/lib/lead-sepet";
import { skuPathSlug } from "@/lib/catalog-product-slug";
import { shopProductPath } from "@/lib/isletme/urun-href";
import { appendWaChatMessage, isInternalWhatsAppPhone } from "@/lib/wa-chat";
import { normalizeWaRecipient } from "@/lib/whatsapp/config";
import { encodeWaMeQueryText } from "@/lib/whatsapp/encode-text";
import { buildWaMeUrl } from "@/lib/whatsapp/link";
import {
  isOwnerSelfWhatsAppNotifyBlocked,
  ownerWhatsAppNotifyPhone,
  ownerWhatsAppNotifyPhones,
  sendWhatsAppText,
  whatsAppNotifyTo,
  whatsAppSendConfigured,
} from "@/lib/whatsapp";
import { ownerWhatsAppAlertText } from "@/lib/notify-lead-format";
import { resolveShopDept } from "@/lib/shop/category-dept";

export { leadBodyForWhatsApp, ownerWhatsAppAlertText } from "@/lib/notify-lead-format";

function env(name: string): string {
  return process.env[name]?.trim() || "";
}

function stripEnvQuotes(raw: string): string {
  let v = raw.trim();
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

/** BotFather token — getUpdates URL veya KEY=value yapıştırmasını tolere eder. */
function telegramBotToken(): string {
  let raw = stripEnvQuotes(env("TELEGRAM_BOT_TOKEN"));
  if (!raw) return "";
  if (/^TELEGRAM_BOT_TOKEN=/i.test(raw)) {
    raw = raw.replace(/^TELEGRAM_BOT_TOKEN=/i, "").trim();
  }
  const fromUrl = raw.match(/\/bot([^/?#\s]+)/i);
  if (fromUrl) return fromUrl[1];
  if (/^https?:\/\//i.test(raw)) {
    return raw
      .replace(/^https?:\/\/api\.telegram\.org\/bot/i, "")
      .replace(/\/.*$/, "");
  }
  return raw;
}

function telegramChatId(): string {
  let raw = stripEnvQuotes(env("TELEGRAM_CHAT_ID"));
  if (!raw) return "";
  if (/^TELEGRAM_CHAT_ID=/i.test(raw)) {
    raw = raw.replace(/^TELEGRAM_CHAT_ID=/i, "").trim();
  }
  const m = raw.match(/^-?\d+/);
  return m ? m[0] : raw.replace(/\D/g, "");
}

function siteUrl(): string {
  return env("NEXT_PUBLIC_SITE_URL") || "https://equsto.com";
}

function isletmeSiparisUrl(siparisNo: string): string {
  const no = String(siparisNo || "").trim();
  const base = `${siteUrl()}/yonetim/isletme?tab=siparisler`;
  if (!no) return base;
  return `${base}&siparis=${encodeURIComponent(no)}`;
}

function smsE164(): string {
  const raw = env("EQUSTO_NOTIFY_SMS_E164") || env("EQUSTO_WHATSAPP_E164");
  const d = raw.replace(/\D/g, "");
  if (!d) return "";
  return d.startsWith("90") ? `+${d}` : `+90${d.replace(/^0/, "")}`;
}

export type NotifyResult = {
  sent: string[];
  skipped: string[];
  errors: string[];
};

export type NotifyChannel = "telegram" | "email" | "sms" | "whatsapp";

export type SendInstantAlertOptions = {
  only?: NotifyChannel[];
  skip?: NotifyChannel[];
  /** WhatsApp’a özel gövde (Telegram’daki Hazır mesaj / wa.me satırları olmadan). */
  whatsappBody?: string;
};

function mergeNotifyResults(...parts: NotifyResult[]): NotifyResult {
  const sent = [...new Set(parts.flatMap((p) => p.sent))];
  const skipped = [...new Set(parts.flatMap((p) => p.skipped))];
  const errors = parts.flatMap((p) => p.errors);
  return { sent, skipped, errors };
}

function channelEnabled(ch: NotifyChannel, opts?: SendInstantAlertOptions): boolean {
  if (opts?.only?.length && !opts.only.includes(ch)) return false;
  if (opts?.skip?.includes(ch)) return false;
  return true;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Telegram / HTML e-posta: wa.me satırında %20 gösterme.
 * Görünen metin sade chat URL'si; tıklanınca hazır mesaj doldurulur.
 */
const WA_CHAT_LINE = /^(WhatsApp \(müşteriye yaz\): )(https:\/\/wa\.me\/\d+)(?:\?text=\S+)?$/;
const HAZIR_PREFIX = "Hazır mesaj: ";
const NOTIFY_FIELD =
  /^(Panel|Zaman|Kim|Tel|E-posta|Kaynak|Referans|Müşteri|Konsept|Tutar|Sipariş|Ödeme|Kalem|Ürünler|Not|Mesaj|Sayfa|WhatsApp)\b/;
const SIPARIS_NO_LINE = /^Sipariş:\s*(EQ-[A-Za-z0-9-]+)\s*$/i;

function linkifyPlainLine(raw: string): string {
  const re = /(https?:\/\/[^\s]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const parts: string[] = [];
  while ((m = re.exec(raw))) {
    parts.push(escapeHtml(raw.slice(last, m.index)));
    const url = m[1];
    parts.push(`<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`);
    last = m.index + url.length;
  }
  parts.push(escapeHtml(raw.slice(last)));
  return parts.join("");
}

function formatNotifyLinesHtml(raw: string, lineJoin: string): string {
  const lines = raw.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const siparisNo = lines[i].match(SIPARIS_NO_LINE);
    if (siparisNo) {
      const no = siparisNo[1];
      const href = isletmeSiparisUrl(no);
      out.push(`Sipariş: <a href="${escapeHtml(href)}">${escapeHtml(no)}</a>`);
      continue;
    }
    const m = lines[i].match(WA_CHAT_LINE);
    if (!m) {
      out.push(linkifyPlainLine(lines[i]));
      continue;
    }
    const label = m[1];
    const chatUrl = m[2];
    let hazir = "";
    if (lines[i + 1]?.startsWith(HAZIR_PREFIX)) {
      hazir = lines[i + 1].slice(HAZIR_PREFIX.length);
      i += 2;
      while (i < lines.length) {
        const next = lines[i];
        if (NOTIFY_FIELD.test(next)) {
          i -= 1;
          break;
        }
        hazir += `\n${next}`;
        i += 1;
      }
    }
    const msg = hazir.trim();
    const href = msg ? `${chatUrl}?text=${encodeWaMeQueryText(msg)}` : chatUrl;
    out.push(
      `${escapeHtml(label)}<a href="${escapeHtml(href)}">${escapeHtml(chatUrl)}</a>`,
    );
    if (msg) {
      out.push(
        escapeHtml(`${HAZIR_PREFIX}${msg}`).replace(/\n/g, lineJoin),
      );
    }
  }
  return out.join(lineJoin);
}

function toTelegramHtml(title: string, body: string): string {
  return formatNotifyLinesHtml(`${title}\n\n${body}`.trim(), "\n");
}

async function sendTelegramMessage(
  token: string,
  chatId: string,
  title: string,
  body: string,
): Promise<void> {
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const payloads: Record<string, unknown>[] = [
    {
      chat_id: chatId,
      text: toTelegramHtml(title, body),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    },
    {
      chat_id: chatId,
      text: `${title}\n\n${body}`.trim().slice(0, 4096),
      disable_web_page_preview: true,
    },
  ];
  let lastErr = "";
  for (const payload of payloads) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (r.ok) return;
    lastErr = (await r.text()).slice(0, 240);
    if (!/parse entities|can't parse/i.test(lastErr)) {
      throw new Error(lastErr);
    }
  }
  throw new Error(lastErr || "Telegram sendMessage failed");
}

function toNotifyEmailHtml(body: string): string {
  const inner = formatNotifyLinesHtml(body.trim(), "<br>\n");
  return `<div style="font-family:Segoe UI,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#111">${inner}</div>`;
}

/** Yapılandırılmış kanallara anlık uyarı (Telegram / e-posta / SMS / WhatsApp). */
export async function sendInstantAlert(
  title: string,
  body: string,
  opts?: SendInstantAlertOptions,
): Promise<NotifyResult> {
  const sent: string[] = [];
  const skipped: string[] = [];
  const errors: string[] = [];
  const text = `${title}\n\n${body}`.trim();

  const tgToken = telegramBotToken();
  const tgChat = telegramChatId();
  if (channelEnabled("telegram", opts) && tgToken && tgChat) {
    try {
      await sendTelegramMessage(tgToken, tgChat, title, body);
      sent.push("telegram");
    } catch (e) {
      errors.push(
        `telegram: ${e instanceof Error ? e.message : String(e)}`
      );
    }
  } else if (channelEnabled("telegram", opts)) {
    skipped.push("telegram");
    console.warn("[notify] telegram skipped: TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing");
  }

  const resendKey = env("RESEND_API_KEY");
  const emailTo = env("EQUSTO_NOTIFY_EMAIL");
  if (channelEnabled("email", opts) && resendKey && emailTo) {
    try {
      const from = env("RESEND_FROM") || "Equsto <onboarding@resend.dev>";
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [emailTo],
          subject: title,
          text: body,
          html: toNotifyEmailHtml(body),
        }),
      });
      if (!r.ok) {
        throw new Error((await r.text()).slice(0, 240));
      }
      sent.push("email");
    } catch (e) {
      errors.push(`email: ${e instanceof Error ? e.message : String(e)}`);
    }
  } else if (channelEnabled("email", opts)) {
    skipped.push("email");
  }

  const twSid = env("TWILIO_ACCOUNT_SID");
  const twToken = env("TWILIO_AUTH_TOKEN");
  const twFrom = env("TWILIO_FROM");
  const to = smsE164();
  if (channelEnabled("sms", opts) && twSid && twToken && twFrom && to) {
    try {
      const auth = Buffer.from(`${twSid}:${twToken}`).toString("base64");
      const r = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${twSid}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            To: to,
            From: twFrom,
            Body: text.slice(0, 1500),
          }),
        }
      );
      if (!r.ok) {
        throw new Error((await r.text()).slice(0, 240));
      }
      sent.push("sms");
    } catch (e) {
      errors.push(`sms: ${e instanceof Error ? e.message : String(e)}`);
    }
  } else if (channelEnabled("sms", opts)) {
    skipped.push("sms");
    if (to && twToken && (!twSid || !twFrom)) {
      errors.push(
        "sms: Twilio eksik — TWILIO_ACCOUNT_SID (AC…) ve TWILIO_FROM (Twilio numarası) gerekli; FROM olarak 0532… kullanılamaz",
      );
    }
  }

  const ownerWaTargets = ownerWhatsAppNotifyPhones();
  const waText = String(opts?.whatsappBody?.trim() || text).slice(0, 4096);
  if (channelEnabled("whatsapp", opts) && whatsAppSendConfigured() && ownerWaTargets.length) {
    let anyOk = false;
    for (const to of ownerWaTargets) {
      try {
        const wa = await sendWhatsAppText(to, waText);
        if (wa.ok) anyOk = true;
        else errors.push(`whatsapp(…${to.slice(-4)}): ${wa.error || "send failed"}`);
      } catch (e) {
        errors.push(
          `whatsapp(…${to.slice(-4)}): ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
    if (anyOk) sent.push("whatsapp");
  } else if (channelEnabled("whatsapp", opts)) {
    skipped.push("whatsapp");
    if (
      whatsAppSendConfigured() &&
      whatsAppNotifyTo() &&
      !ownerWaTargets.length &&
      isOwnerSelfWhatsAppNotifyBlocked()
    ) {
      errors.push(
        "whatsapp: Bildirim hedefi Green API hattıyla aynı — WHATSAPP_NOTIFY_ALT_TO (ikinci hat) tanımlayın",
      );
    }
  }

  return { sent, skipped, errors };
}

/** Telegram/e-posta bildirimine tıklanabilir wa.me (müşteriye cevap). */
function customerWhatsAppLines(
  tel: string | null | undefined,
  previewMessage?: string | null
): string[] {
  const phone = normalizeWaRecipient(String(tel || ""));
  if (!phone) {
    return [
      "WhatsApp: Müşteri telefonu yok — site handoff (wa.me) bekleyin veya panelden dönün.",
    ];
  }

  const intro = "Merhaba, equsto.com üzerinden yazmıştınız.";
  const msg = String(previewMessage || "").trim();
  const text = [intro, msg].filter(Boolean).join("\n\n").slice(0, 800);
  const chatUrl = buildWaMeUrl(phone);
  if (!chatUrl) return [];

  // Düz metinde sorgu yok (%20 görünmesin). Tıklanabilir prefill HTML/Telegram'da.
  return [
    `WhatsApp (müşteriye yaz): ${chatUrl}`,
    text ? `Hazır mesaj: ${text}` : "",
  ].filter(Boolean);
}

function leadBody(m: Musteri): string {
  return [
    `Kim: ${m.yetkili || "Ziyaretçi"}`,
    m.tel ? `Tel: ${m.tel}` : "",
    m.mail ? `E-posta: ${m.mail}` : "",
    m.mesaj ? `Mesaj: ${m.mesaj}` : "",
    m.not && !m.mesaj ? `Not: ${m.not}` : "",
    (() => {
      const sepet = formatLeadSepet(leadSepetFromItems(m.sepet ?? []));
      return sepet ? `Sepet:\n${sepet}` : "";
    })(),
    m.kaynak ? `Kaynak: ${m.kaynak}` : "",
    m.sayfa ? `Sayfa: ${m.sayfa}` : "",
    ...customerWhatsAppLines(m.tel, m.mesaj),
    `Zaman: ${m.createdAt.toISOString()}`,
    `Panel: ${siteUrl()}/yonetim/isletme`,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function notifyNewLead(m: Musteri): Promise<NotifyResult> {
  const title = "Equsto — yeni mesaj (kedi sohbet)";
  return sendInstantAlert(title, leadBody(m), {
    whatsappBody: ownerWhatsAppAlertText(title, m),
  });
}

/** WhatsApp modal — sahip bildirimi (WA / Telegram / e-posta). */
export async function notifyWhatsAppModalLead(m: Musteri): Promise<NotifyResult> {
  const title = "Equsto — WhatsApp modal mesajı";
  const body = leadBody(m);
  const waBody = ownerWhatsAppAlertText(title, m);
  const ownerTargets = ownerWhatsAppNotifyPhones();

  if (isOwnerSelfWhatsAppNotifyBlocked() && !ownerTargets.length) {
    const push = await sendInstantAlert(title, body, {
      only: ["telegram", "email"],
    });
    if (!push.sent.length) {
      console.warn(
        "[notify] whatsapp-modal: Green API hattı kendine WA alamaz; Telegram veya WHATSAPP_NOTIFY_ALT_TO gerekli",
        push,
      );
    }
    return push;
  }

  const ownerWa = ownerTargets.length
    ? await sendInstantAlert(title, body, {
        only: ["whatsapp"],
        whatsappBody: waBody,
      })
    : { sent: [] as string[], skipped: ["whatsapp"], errors: [] as string[] };
  const rest = await sendInstantAlert(title, body, { skip: ["whatsapp", "sms"] });
  const merged = mergeNotifyResults(ownerWa, rest);
  if (ownerTargets.length && !merged.sent.includes("whatsapp")) {
    console.warn("[notify] whatsapp-modal: sahip WA bildirimi gönderilemedi", merged);
  }
  return merged;
}

/** Müşteriye WhatsApp onayı (Green API / Meta — telefon profilde kayıtlı olmalı) */
export async function notifyCustomerLeadAck(m: Musteri): Promise<void> {
  if (!whatsAppSendConfigured()) return;
  const to = normalizeWaRecipient(m.tel);
  if (!to) return;
  // Sahip kendi hattıyla test edince ack, bildirimin üzerine biner → yalnız mesaj gibi görünür
  if (isInternalWhatsAppPhone(to) || ownerWhatsAppNotifyPhones().includes(to)) {
    return;
  }
  const preview = String(m.mesaj || "").trim().slice(0, 240);
  const text = [
    "Equsto — mesajınız alındı.",
    preview ? `"${preview}"` : "",
    "En kısa sürede size dönüş yapacağız.",
  ]
    .filter(Boolean)
    .join("\n\n");
  const wa = await sendWhatsAppText(to, text);
  if (!wa.ok) {
    console.error("[notify] customer wa ack", wa.error);
    return;
  }
  void appendWaChatMessage({
    phone: to,
    role: "team",
    body: text,
    waMessageId: wa.messageId,
  }).catch((e) => console.error("[wa-chat] customer ack", e));
}

function siparisUrunSatirlari(s: Siparis): string[] {
  const kalemler = Array.isArray(s.kalemler) ? (s.kalemler as unknown[]) : [];
  const lines: string[] = [];
  for (const raw of kalemler) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const name = String(row.ad || row.name || "").trim() || "Ürün";
    const adet = Math.max(1, Number(row.adet ?? 1) || 1);
    const label = adet > 1 ? `${name} ×${adet}` : name;
    let path =
      shopProductPath(row.href) ||
      shopProductPath(row.url) ||
      shopProductPath(row.product_url);
    if (!path) {
      const sku = String(row.sku || row.model || row.urun_kodu || "").trim();
      const dept =
        resolveShopDept({
          dept: row.dept,
          category: row.kategori || row.category,
        }) || "";
      const slug = String(row.url_slug || "").trim() || (sku ? skuPathSlug(sku) : "");
      if (dept && slug) path = `/shop/${dept}/${slug}`;
    }
    if (path) {
      lines.push(`• ${label}`);
      lines.push(`  ${siteUrl()}${path}`);
    } else {
      lines.push(`• ${label}`);
    }
  }
  if (!lines.length) return [];
  return ["Ürünler:", ...lines];
}

function siparisBody(s: Siparis): string {
  const panel = isletmeSiparisUrl(s.siparisNo);
  return [
    `Sipariş: ${s.siparisNo}`,
    panel,
    `Müşteri: ${s.musteriAd || "—"}`,
    s.musteriTel ? `Tel: ${s.musteriTel}` : "",
    s.musteriMail ? `E-posta: ${s.musteriMail}` : "",
    `Ödeme: ${s.odemeDurum || "yok"}`,
    `Kalem: ${s.toplamKalem} · Adet: ${s.toplamAdet}`,
    `Tutar: ₺${Number(s.toplamTl)}`,
    s.kaynak ? `Kaynak: ${s.kaynak}` : "",
    ...siparisUrunSatirlari(s),
    ...customerWhatsAppLines(
      s.musteriTel,
      `Sipariş ${s.siparisNo} (${Number(s.toplamTl)} TL) hakkında yazıyorum.`,
    ),
    `Panel: ${panel}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function notifyNewSiparis(s: Siparis): Promise<NotifyResult> {
  return sendInstantAlert("Equsto — yeni sipariş", siparisBody(s));
}

export async function notifyNewTeklif(t: {
  ref_no: string;
  musteri_ad: string;
  musteri_tel: string;
  musteri_mail: string;
  konsept: string;
  toplam_tl: number;
  kaynak: string | null;
}): Promise<NotifyResult> {
  return sendInstantAlert(
    "Equsto — yeni PFOS teklifi",
    [
      `Referans: ${t.ref_no}`,
      `Müşteri: ${t.musteri_ad || "—"}`,
      t.musteri_tel ? `Tel: ${t.musteri_tel}` : "",
      t.musteri_mail ? `E-posta: ${t.musteri_mail}` : "",
      t.konsept ? `Konsept: ${t.konsept}` : "",
      `Tutar (TL tahmini): ₺${Number(t.toplam_tl).toLocaleString("tr-TR")}`,
      t.kaynak ? `Kaynak: ${t.kaynak}` : "",
      ...customerWhatsAppLines(
        t.musteri_tel,
        `PFOS teklif ${t.ref_no} hakkında yazıyorum.`,
      ),
      `Panel: ${siteUrl()}/yonetim/isletme`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

export function notifyChannelsConfigured(): string[] {
  const out: string[] = [];
  if (telegramBotToken() && telegramChatId()) out.push("telegram");
  if (env("RESEND_API_KEY") && env("EQUSTO_NOTIFY_EMAIL")) out.push("email");
  if (
    env("TWILIO_ACCOUNT_SID") &&
    env("TWILIO_AUTH_TOKEN") &&
    env("TWILIO_FROM") &&
    smsE164()
  ) {
    out.push("sms");
  }
  if (whatsAppSendConfigured() && ownerWhatsAppNotifyPhones().length) out.push("whatsapp");
  return out;
}

/** Vercel tanılama — değerler loglanmaz, yalnızca dolu/boş */
export function notifyEnvHints() {
  return {
    TELEGRAM_BOT_TOKEN: telegramBotToken() ? "set" : "missing",
    TELEGRAM_CHAT_ID: telegramChatId() ? "set" : "missing",
    RESEND_API_KEY: env("RESEND_API_KEY") ? "set" : "missing",
    EQUSTO_NOTIFY_EMAIL: env("EQUSTO_NOTIFY_EMAIL") ? "set" : "missing",
    owner_self_wa_blocked: isOwnerSelfWhatsAppNotifyBlocked() ? "yes" : "no",
    owner_wa_notify_target: ownerWhatsAppNotifyPhone() ? "set" : "missing",
    owner_wa_notify_count: String(ownerWhatsAppNotifyPhones().length),
    WHATSAPP_NOTIFY_ALT_TO: env("WHATSAPP_NOTIFY_ALT_TO") ? "set" : "missing",
  };
}
