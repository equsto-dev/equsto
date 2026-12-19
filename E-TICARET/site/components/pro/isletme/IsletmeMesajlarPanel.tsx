"use client";

import { ProTable } from "@ant-design/pro-components";
import { App, Button, Drawer, Space, Tag, Typography } from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import AdminAlanFormu, { type AlanSection } from "@/components/pro/isletme/AdminAlanFormu";
import { mailHref, telHref, waHref } from "@/lib/isletme/iletisim-link";
import { parseSiparisNot } from "@/lib/isletme/parse-siparis-not";
import { siparisNotBolumleri } from "@/lib/isletme/siparis-not-alanlari";
import { loadWaGirisState, markWaYazildi, waGirisMetni, type WaGirisState } from "@/lib/isletme/wa-giris";
import { fetchMusteriler, type MusteriAdminRow } from "@/lib/pro-admin-client";
import { shopProductPath } from "@/lib/isletme/urun-href";
import {
  extractSayfaUrlFromWhatsAppText,
  normalizeSayfaHref,
} from "@/lib/whatsapp/sayfa-url";
import { useAdminTablePagination } from "@/lib/yonetim/table-pagination";

const KAYNAK_LABEL: Record<string, string> = {
  "whatsapp-modal": "WhatsApp chat",
  "iletisim-fab": "İletişim formu (FAB)",
  "iletisim-sayfa": "İletişim sayfası formu",
  web: "Web",
};

function kaynakTag(kaynak: string | null) {
  const key = String(kaynak || "web").trim();
  const label = KAYNAK_LABEL[key] || key || "—";
  const color =
    key === "whatsapp-modal" ? "green" : key === "iletisim-fab" ? "blue" : "default";
  return <Tag color={color}>{label}</Tag>;
}

function formatTrDate(iso: string) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("tr-TR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function sayfaLabel(href: string): string {
  try {
    const u = new URL(href);
    const path = `${u.pathname}${u.search}` || "/";
    return path.length > 48 ? `${path.slice(0, 45)}…` : path;
  } catch {
    return href.length > 48 ? `${href.slice(0, 45)}…` : href;
  }
}

/** Kayıtlı sayfa alanı veya mesaj içindeki handoff URL'si */
function resolveSayfaHref(row: MusteriAdminRow): string | null {
  const direct = normalizeSayfaHref(row.sayfa);
  if (direct) return direct;
  const fromMsg = extractSayfaUrlFromWhatsAppText(
    `${row.mesaj || ""}\n${row.not || ""}`,
  );
  return normalizeSayfaHref(fromMsg);
}

function sepetLines(row: MusteriAdminRow): string {
  const items = Array.isArray(row.sepet) ? row.sepet : [];
  if (!items.length) return "";
  return items
    .map((it, i) => {
      const qty = Number(it.q) > 1 ? ` (x${it.q})` : "";
      const bits = [it.n, it.b, it.c, it.p].map((x) => String(x || "").trim()).filter(Boolean);
      const line = `${i + 1}. ${bits.join(" — ")}${qty}`;
      const path = shopProductPath(it.href);
      return path ? `${line}\n   https://equsto.com${path}` : line;
    })
    .join("\n");
}

function messageBody(row: MusteriAdminRow): string {
  const mesaj = String(row.mesaj || "").trim();
  if (mesaj) return mesaj;
  return String(row.not || "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !/^(kaynak|sayfa)\s*:/i.test(line))
    .join("\n")
    .trim();
}

function mesajFormu(
  row: MusteriAdminRow,
  giris: string | undefined,
  onWa: () => void,
): AlanSection[] {
  const tel = String(row.tel || "").trim();
  const mail = String(row.mail || "").trim();
  const ad = row.yetkili || "Ziyaretçi";
  const wa = waHref(tel, giris);
  const call = telHref(tel);
  const mailTo = mailHref(mail, "Equsto dönüş");
  const href = resolveSayfaHref(row);
  const productPath = href ? shopProductPath(href) : null;
  const body = messageBody(row);
  const parsed = parseSiparisNot(body);
  const sepet = sepetLines(row);
  const gonderen: AlanSection = {
    title: "Gönderen",
    headline: ad,
    facts: [
      ...(row.firma ? [{ label: "Firma", value: row.firma, copyText: row.firma }] : []),
      ...(tel ? [{ label: "Telefon", value: tel, copyText: tel }] : []),
      ...(mail ? [{ label: "E-posta", value: mail, copyText: mail }] : []),
      { label: "Tarih", value: formatTrDate(row.created_at) },
      {
        label: "Kaynak",
        value: KAYNAK_LABEL[String(row.kaynak || "web").trim()] || row.kaynak || "—",
      },
      ...(productPath
        ? [{ label: "Ürün", value: productPath, copyText: `https://equsto.com${productPath}` }]
        : []),
    ],
    actions: [
      ...(wa ? [{ label: "WhatsApp'ta yanıtla", href: wa, tone: "wa" as const, onClick: onWa }] : []),
      ...(call ? [{ label: "Ara", href: call, tone: "call" as const }] : []),
      ...(mailTo ? [{ label: "E-posta yaz", href: mailTo, tone: "mail" as const }] : []),
      ...(productPath
        ? [{ label: "Ürünü aç", href: `https://equsto.com${productPath}`, tone: "map" as const }]
        : href
          ? [{ label: "Sayfayı aç", href, tone: "map" as const }]
          : []),
    ],
  };
  const sections = [gonderen, ...siparisNotBolumleri(parsed, { mesajBaslik: "Mesaj" })];
  if (sepet) {
    sections.push({
      title: row.sepet_kaynak === "guncel" ? "Sepet · şu anki" : "Sepet · mesaj anı",
      body: sepet,
      actions: [{ label: "Sepeti kopyala", copyText: sepet, tone: "copy" }],
    });
  } else {
    sections.push({
      title: "Sepet",
      body: "Sepet kaydı yok.",
      actions: [],
    });
  }
  return sections;
}

function isInboxLead(row: MusteriAdminRow) {
  const kaynak = String(row.kaynak || "").trim();
  const mesaj = String(row.mesaj || row.not || "").trim();
  if (mesaj) return true;
  return kaynak === "whatsapp-modal" || kaynak === "iletisim-fab";
}

export default function IsletmeMesajlarPanel() {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<MusteriAdminRow[]>([]);
  const [detail, setDetail] = useState<MusteriAdminRow | null>(null);
  const [waGiris, setWaGiris] = useState<WaGirisState | null>(null);
  const tablePagination = useAdminTablePagination();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchMusteriler();
      if (res.error) message.warning(res.error);
      setRows(res.rows);
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setWaGiris(loadWaGirisState());
  }, []);

  function noteWa(id: string) {
    markWaYazildi(id);
    setWaGiris(loadWaGirisState());
  }

  function waFor(row: MusteriAdminRow) {
    return waHref(row.tel, waGirisMetni(row.created_at, row.id, waGiris));
  }

  const inboxRows = useMemo(
    () =>
      rows
        .filter(isInboxLead)
        .sort(
          (a, b) =>
            new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
        ),
    [rows],
  );

  return (
    <>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
        Satıra tıklayınca mesaj form olarak açılır. Sepet sütunu, müşterinin mesaj
        anındaki ürünlerini gösterir. Sepete eklenenler Sepetler sekmesinde durur.
        Telefon, e-posta ve adres alanlarından WhatsApp, arama veya haritaya
        geçebilir, metni kopyalayabilirsiniz.
      </Typography.Paragraph>

      <Space style={{ marginBottom: 16 }}>
        <Button type="primary" onClick={load}>
          Yenile
        </Button>
        <Typography.Text type="secondary">
          {inboxRows.length} mesaj
        </Typography.Text>
      </Space>

      <ProTable<MusteriAdminRow>
        rowKey="id"
        loading={loading}
        search={{ labelWidth: "auto" }}
        options={false}
        pagination={tablePagination}
        dataSource={inboxRows}
        onRow={(r) => ({
          onClick: () => setDetail(r),
          style: { cursor: "pointer" },
        })}
        locale={{
          emptyText: loading
            ? "Yükleniyor…"
            : "Henüz mesaj yok. Siteden WhatsApp chat veya iletişim formu ile test gönderin.",
        }}
        columns={[
          {
            title: "Tarih",
            dataIndex: "created_at",
            width: 150,
            render: (_, r) => formatTrDate(r.created_at),
            sorter: (a, b) =>
              new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
            defaultSortOrder: "descend",
          },
          {
            title: "Kaynak",
            dataIndex: "kaynak",
            width: 130,
            render: (_, r) => kaynakTag(r.kaynak),
            filters: [
              { text: "WhatsApp chat", value: "whatsapp-modal" },
              { text: "İletişim formu", value: "iletisim-fab" },
              { text: "Web", value: "web" },
            ],
            onFilter: (val, r) => String(r.kaynak || "web") === String(val),
          },
          { title: "Yetkili", dataIndex: "yetkili", width: 140 },
          {
            title: "Telefon",
            dataIndex: "tel",
            width: 130,
            render: (_, r) => {
              const link = waFor(r);
              return link ? (
                <a
                  href={link}
                  onClick={(e) => {
                    e.stopPropagation();
                    noteWa(r.id);
                  }}
                >
                  {r.tel}
                </a>
              ) : (
                r.tel || "—"
              );
            },
          },
          { title: "E-posta", dataIndex: "mail", ellipsis: true, width: 180 },
          {
            title: "Mesaj",
            dataIndex: "mesaj",
            ellipsis: true,
            render: (_, r) => {
              const text = messageBody(r).replace(/\s+/g, " ").trim() || "—";
              return <span>{text}</span>;
            },
          },
          {
            title: "Sepet",
            dataIndex: "sepet",
            width: 220,
            ellipsis: true,
            render: (_, r) => {
              const items = Array.isArray(r.sepet) ? r.sepet : [];
              if (!items.length) return <Typography.Text type="secondary">—</Typography.Text>;
              const first = items[0];
              const firstName = String(first?.n || first?.c || "ürün").trim();
              const firstPath = shopProductPath(first?.href);
              const more = items.length > 1 ? ` +${items.length - 1}` : "";
              const tag = r.sepet_kaynak === "guncel" ? " · güncel" : "";
              return (
                <span>
                  {items.length} ürün ·{" "}
                  {firstPath ? (
                    <Typography.Link
                      href={`https://equsto.com${firstPath}`}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {firstName}
                    </Typography.Link>
                  ) : (
                    firstName
                  )}
                  {more}
                  {tag}
                </span>
              );
            },
          },
          {
            title: "Sayfa",
            dataIndex: "sayfa",
            ellipsis: true,
            width: 220,
            render: (_, r) => {
              const href = resolveSayfaHref(r);
              const productPath = href ? shopProductPath(href) : null;
              if (productPath) {
                return (
                  <Typography.Link
                    href={productPath}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {sayfaLabel(productPath)}
                  </Typography.Link>
                );
              }
              if (href) {
                return (
                  <Typography.Link
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {sayfaLabel(href)}
                  </Typography.Link>
                );
              }
              const raw = String(r.sayfa || "").trim();
              if (!raw || raw === "whatsapp") {
                return <Typography.Text type="secondary">WhatsApp</Typography.Text>;
              }
              return raw;
            },
          },
          {
            title: "İşlem",
            width: 110,
            render: (_, r) => {
              const link = waFor(r);
              if (!link) return "—";
              return (
                <Button
                  size="small"
                  href={link}
                  onClick={(e) => {
                    e.stopPropagation();
                    noteWa(r.id);
                  }}
                >
                  WhatsApp
                </Button>
              );
            },
          },
        ]}
      />

      <Drawer
        title={detail?.yetkili || "Mesaj"}
        open={!!detail}
        onClose={() => setDetail(null)}
        width={640}
        extra={detail ? kaynakTag(detail.kaynak) : null}
      >
        {detail && (
          <AdminAlanFormu
            sections={mesajFormu(
              detail,
              waGirisMetni(detail.created_at, detail.id, waGiris),
              () => noteWa(detail.id),
            )}
          />
        )}
      </Drawer>
    </>
  );
}
