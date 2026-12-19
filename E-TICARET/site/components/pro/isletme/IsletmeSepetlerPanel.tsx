"use client";

import { ProTable } from "@ant-design/pro-components";
import { App, Button, Drawer, Space, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import AdminAlanFormu, { type AlanSection } from "@/components/pro/isletme/AdminAlanFormu";
import {
  fetchSepetEklemeler,
  type SepetEklemeAdminRow,
  type AcikSepetAdminRow,
} from "@/lib/pro-admin-client";
import { shopProductPath } from "@/lib/isletme/urun-href";
import { useAdminTablePagination } from "@/lib/yonetim/table-pagination";

type SepetSatir = { n?: string; b?: string; c?: string; p?: string; q?: number; href?: string };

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

function urunYolu(href: unknown): string | null {
  return shopProductPath(href);
}

function tamLink(href: unknown): string {
  const path = urunYolu(href);
  return path ? `https://equsto.com${path}` : "";
}

function sepetText(items: SepetSatir[] | undefined): string {
  const list = Array.isArray(items) ? items : [];
  return list
    .map((it, i) => {
      const qty = Number(it.q) > 1 ? ` (x${it.q})` : "";
      const bits = [it.n, it.b, it.c, it.p].map((x) => String(x || "").trim()).filter(Boolean);
      const line = `${i + 1}. ${bits.join(" — ")}${qty}`;
      const link = tamLink(it.href);
      return link ? `${line}\n   ${link}` : line;
    })
    .join("\n");
}

function UrunBaglantisi({
  href,
  label,
}: {
  href?: string;
  label: string;
}) {
  const link = tamLink(href);
  if (!link) return <span>{label}</span>;
  return (
    <Typography.Link
      href={link}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
    >
      {label}
    </Typography.Link>
  );
}

function SepetBaglantilari({ items }: { items: SepetSatir[] | undefined }) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return <>—</>;
  return (
    <span>
      {list.map((it, i) => {
        const name = String(it.n || "ürün").trim() || "ürün";
        const qty = Number(it.q) > 1 ? ` (x${it.q})` : "";
        return (
          <span key={`${name}-${i}`}>
            {i > 0 ? " · " : ""}
            <UrunBaglantisi href={it.href} label={`${name}${qty}`} />
          </span>
        );
      })}
    </span>
  );
}

export default function IsletmeSepetlerPanel() {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<SepetEklemeAdminRow[]>([]);
  const [acik, setAcik] = useState<AcikSepetAdminRow[]>([]);
  const [detail, setDetail] = useState<SepetEklemeAdminRow | null>(null);
  const tablePagination = useAdminTablePagination();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchSepetEklemeler();
      if (res.error) message.warning(res.error);
      setRows(res.rows);
      setAcik(res.acik);
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    load();
  }, [load]);

  const detailLink = detail ? tamLink(detail.href) : "";
  const detailSections: AlanSection[] = detail
    ? [
        {
          title: "Eklenen",
          headline: detail.urun || "Ürün",
          facts: [
            { label: "Kim", value: detail.kim || "Ziyaretçi" },
            ...(detail.tel ? [{ label: "Telefon", value: detail.tel, copyText: detail.tel }] : []),
            ...(detail.mail ? [{ label: "E-posta", value: detail.mail, copyText: detail.mail }] : []),
            { label: "Adet", value: String(detail.adet || 1) },
            { label: "Tarih", value: formatTrDate(detail.created_at) },
            ...(detailLink
              ? [{ label: "Ürün linki", value: detailLink, copyText: detailLink }]
              : []),
          ],
          actions: detailLink
            ? [{ label: "Ürünü aç", href: detailLink, tone: "map" as const }]
            : [],
        },
        {
          title: "Sepet",
          body: sepetText(detail.sepet) || "Sepet boş.",
          actions: sepetText(detail.sepet)
            ? [{ label: "Sepeti kopyala", copyText: sepetText(detail.sepet), tone: "copy" }]
            : [],
        },
      ]
    : [];

  return (
    <>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
        Müşteri sepete ürün eklediğinde kayıt burada durur ve size bildirim gider.
        Ürün adına tıklayınca ürün sayfası açılır. Satıra tıklayınca o andaki sepet açılır.
      </Typography.Paragraph>

      <Space style={{ marginBottom: 16 }}>
        <Button type="primary" onClick={load}>
          Yenile
        </Button>
        <Typography.Text type="secondary">{rows.length} ekleme</Typography.Text>
      </Space>

      <ProTable<SepetEklemeAdminRow>
        rowKey="id"
        loading={loading}
        search={false}
        options={false}
        pagination={tablePagination}
        dataSource={rows}
        onRow={(r) => ({
          onClick: () => setDetail(r),
          style: { cursor: "pointer" },
        })}
        locale={{
          emptyText: loading ? "Yükleniyor…" : "Henüz sepete ekleme yok.",
        }}
        columns={[
          {
            title: "Tarih",
            dataIndex: "created_at",
            width: 150,
            render: (_, r) => formatTrDate(r.created_at),
          },
          { title: "Kim", dataIndex: "kim", width: 160 },
          {
            title: "Telefon",
            dataIndex: "tel",
            width: 130,
            render: (_, r) => r.tel || "—",
          },
          {
            title: "Ürün",
            dataIndex: "urun",
            render: (_, r) => {
              const bits = [r.urun, r.marka, r.kod].filter(Boolean);
              const qty = r.adet > 1 ? ` (x${r.adet})` : "";
              const label = `${bits.join(" — ")}${qty}`;
              const link = tamLink(r.href);
              return (
                <span>
                  <UrunBaglantisi href={r.href} label={label} />
                  {link ? (
                    <>
                      <br />
                      <Typography.Link
                        href={link}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        style={{ fontSize: 12, wordBreak: "break-all" }}
                      >
                        {link}
                      </Typography.Link>
                    </>
                  ) : null}
                </span>
              );
            },
          },
          {
            title: "Sepet",
            dataIndex: "sepet",
            width: 280,
            render: (_, r) => <SepetBaglantilari items={r.sepet} />,
          },
        ]}
      />

      <Typography.Title level={5} style={{ marginTop: 28 }}>
        Açık sepetler
      </Typography.Title>
      <ProTable<AcikSepetAdminRow>
        rowKey="cartKey"
        loading={loading}
        search={false}
        options={false}
        pagination={tablePagination}
        dataSource={acik}
        locale={{ emptyText: loading ? "Yükleniyor…" : "Açık sepet yok." }}
        columns={[
          {
            title: "Güncelleme",
            dataIndex: "updated_at",
            width: 150,
            render: (_, r) => formatTrDate(r.updated_at),
          },
          { title: "Kim", dataIndex: "kim", width: 180 },
          {
            title: "Telefon",
            dataIndex: "tel",
            width: 130,
            render: (_, r) => r.tel || "—",
          },
          {
            title: "Sepet",
            dataIndex: "sepet",
            render: (_, r) => <SepetBaglantilari items={r.sepet} />,
          },
        ]}
      />

      <Drawer
        title={detail?.urun || "Sepet"}
        open={!!detail}
        onClose={() => setDetail(null)}
        width={560}
      >
        {detail ? <AdminAlanFormu sections={detailSections} /> : null}
      </Drawer>
    </>
  );
}
