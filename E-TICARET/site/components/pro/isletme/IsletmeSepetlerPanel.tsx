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
import { useAdminTablePagination } from "@/lib/yonetim/table-pagination";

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

function sepetText(
  items: Array<{ n?: string; b?: string; c?: string; p?: string; q?: number }> | undefined,
): string {
  const list = Array.isArray(items) ? items : [];
  return list
    .map((it, i) => {
      const qty = Number(it.q) > 1 ? ` (x${it.q})` : "";
      const bits = [it.n, it.b, it.c, it.p].map((x) => String(x || "").trim()).filter(Boolean);
      return `${i + 1}. ${bits.join(" — ")}${qty}`;
    })
    .join("\n");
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
          ],
          actions: [],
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
        Satıra tıklayınca o andaki sepet açılır.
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
            ellipsis: true,
            render: (_, r) => {
              const bits = [r.urun, r.marka, r.kod].filter(Boolean);
              const qty = r.adet > 1 ? ` (x${r.adet})` : "";
              return `${bits.join(" — ")}${qty}`;
            },
          },
          {
            title: "Sepet",
            dataIndex: "sepet",
            width: 220,
            ellipsis: true,
            render: (_, r) => {
              const items = Array.isArray(r.sepet) ? r.sepet : [];
              if (!items.length) return "—";
              const first = String(items[0]?.n || "ürün");
              return items.length > 1 ? `${items.length} ürün · ${first}` : first;
            },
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
            ellipsis: true,
            render: (_, r) => sepetText(r.sepet).replace(/\n/g, " · ") || "—",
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
