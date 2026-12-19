/** Kedi sohbet / lead bildirim gövdeleri (DB bağımlılığı yok). */

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || "") || "https://equsto.com";
}

export type LeadNotifyFields = {
  yetkili?: string | null;
  tel?: string | null;
  mail?: string | null;
  mesaj?: string | null;
  not?: string | null;
  kaynak?: string | null;
  sayfa?: string | null;
  sepet?: unknown;
};

function formatNotifySepet(raw: unknown): string {
  if (!Array.isArray(raw) || !raw.length) return "";
  return raw
    .map((item, i) => {
      if (!item || typeof item !== "object") return "";
      const it = item as { n?: unknown; b?: unknown; c?: unknown; p?: unknown; q?: unknown };
      const bits = [it.n, it.b, it.c, it.p].map((x) => String(x || "").trim()).filter(Boolean);
      if (!bits.length) return "";
      const qty = Number(it.q) > 1 ? ` (x${Number(it.q)})` : "";
      const line = `${i + 1}. ${bits.join(" — ")}${qty}`;
      const href = String((it as { href?: unknown }).href || "").trim();
      const path = href.startsWith("/shop/") ? href.split("?")[0] : "";
      return path ? `${line}\n   https://equsto.com${path}` : line;
    })
    .filter(Boolean)
    .join("\n");
}

/**
 * Sahip WhatsApp bildirimi — gönderen bilgileri her zaman üstte (önizlemede de görünsün).
 * Telegram’daki “Hazır mesaj / wa.me” satırları yok.
 */
export function leadBodyForWhatsApp(m: LeadNotifyFields): string {
  const name = String(m.yetkili || "").trim() || "Ziyaretçi";
  const tel = String(m.tel || "").trim() || "—";
  const mail = String(m.mail || "").trim() || "—";
  const msg = String(m.mesaj || m.not || "").trim() || "—";
  const kaynak = String(m.kaynak || "").trim();
  const sayfa = String(m.sayfa || "").trim();

  const lines = [
    `Gönderen: ${name}`,
    `Telefon: ${tel}`,
    `E-posta: ${mail}`,
  ];
  if (kaynak) lines.push(`Kaynak: ${kaynak}`);
  if (sayfa) lines.push(`Sayfa: ${sayfa}`);
  const sepet = formatNotifySepet(m.sepet);
  lines.push("", "Mesaj:", msg);
  if (sepet) lines.push("", "Sepet:", sepet);
  lines.push("", `Panel: ${siteUrl()}/yonetim/isletme`);
  return lines.join("\n");
}

export function ownerWhatsAppAlertText(
  title: string,
  m: LeadNotifyFields,
): string {
  const name = String(m.yetkili || "").trim() || "Ziyaretçi";
  const tel = String(m.tel || "").trim();
  const head = tel ? `${title} — ${name} · ${tel}` : `${title} — ${name}`;
  return `${head}\n\n${leadBodyForWhatsApp(m)}`.trim();
}
