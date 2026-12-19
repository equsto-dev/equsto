"use client";

import {
  BarChartOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  MessageOutlined,
  SettingOutlined,
  ShoppingOutlined,
  TagOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@ant-design/pro-components";
import { Tabs } from "antd";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

const IsletmeSiparislerPanel = dynamic(
  () => import("@/components/pro/isletme/IsletmeSiparislerPanel"),
  { loading: () => null },
);
const IsletmeTekliflerPanel = dynamic(
  () => import("@/components/pro/isletme/IsletmeTekliflerPanel"),
  { loading: () => null },
);
const IsletmeMusterilerPanel = dynamic(
  () => import("@/components/pro/isletme/IsletmeMusterilerPanel"),
  { loading: () => null },
);
const IsletmeMesajlarPanel = dynamic(
  () => import("@/components/pro/isletme/IsletmeMesajlarPanel"),
  { loading: () => null },
);
const IsletmeSepetlerPanel = dynamic(
  () => import("@/components/pro/isletme/IsletmeSepetlerPanel"),
  { loading: () => null },
);
const IsletmeRaporlarPanel = dynamic(
  () => import("@/components/pro/isletme/IsletmeRaporlarPanel"),
  { loading: () => null },
);
const IsletmeKullaniciRaporPanel = dynamic(
  () => import("@/components/pro/isletme/IsletmeKullaniciRaporPanel"),
  { loading: () => null },
);
const IsletmeAyarlarPanel = dynamic(
  () => import("@/components/pro/isletme/IsletmeAyarlarPanel"),
  { loading: () => null },
);
const IsletmePazarlamaPanel = dynamic(
  () => import("@/components/pro/isletme/IsletmePazarlamaPanel"),
  { loading: () => null },
);

const IsletmePfosUsagePanel = dynamic(
  () => import("@/components/pro/isletme/IsletmePfosUsagePanel"),
  { loading: () => null },
);

const TAB_KEYS = [
  "siparisler",
  "teklifler",
  "pfos",
  "mesajlar",
  "sepetler",
  "musteriler",
  "raporlar",
  "kullanici",
  "ayarlar",
  "pazarlama",
] as const;

type TabKey = (typeof TAB_KEYS)[number];

function isTabKey(v: string | null): v is TabKey {
  return !!v && (TAB_KEYS as readonly string[]).includes(v);
}

function tabPanel(key: TabKey, focusSiparis: string | null) {
  switch (key) {
    case "siparisler":
      return <IsletmeSiparislerPanel focusSiparis={focusSiparis} />;
    case "teklifler":
      return <IsletmeTekliflerPanel />;
    case "pfos":
      return <IsletmePfosUsagePanel />;
    case "mesajlar":
      return <IsletmeMesajlarPanel />;
    case "sepetler":
      return <IsletmeSepetlerPanel />;
    case "musteriler":
      return <IsletmeMusterilerPanel />;
    case "raporlar":
      return <IsletmeRaporlarPanel />;
    case "kullanici":
      return <IsletmeKullaniciRaporPanel />;
    case "ayarlar":
      return <IsletmeAyarlarPanel />;
    case "pazarlama":
      return <IsletmePazarlamaPanel />;
    default:
      return null;
  }
}

function IsletmePageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const focusSiparis = String(searchParams.get("siparis") || "").trim() || null;
  const activeTab: TabKey = isTabKey(rawTab) ? rawTab : "siparisler";

  function onTabChange(key: string) {
    const next = isTabKey(key) ? key : "siparisler";
    const qs = new URLSearchParams();
    qs.set("tab", next);
    router.replace(`/yonetim/isletme?${qs.toString()}`, { scroll: false });
  }

  return (
    <PageContainer
      title="İşletme"
      subTitle="Sipariş, teklif, mesaj, müşteri, rapor, kullanıcı, ayarlar ve pazarlama"
    >
      <Tabs
        activeKey={activeTab}
        onChange={onTabChange}
        destroyInactiveTabPane
        items={[
          {
            key: "siparisler",
            label: (
              <>
                <ShoppingOutlined /> Siparişler
              </>
            ),
            children: tabPanel("siparisler", focusSiparis),
          },
          {
            key: "teklifler",
            label: (
              <>
                <FileTextOutlined /> Teklifler
              </>
            ),
            children: tabPanel("teklifler", null),
          },
          {
            key: "pfos",
            label: (
              <>
                <ExperimentOutlined /> PFOS
              </>
            ),
            children: tabPanel("pfos", null),
          },
          {
            key: "mesajlar",
            label: (
              <>
                <MessageOutlined /> Mesajlar
              </>
            ),
            children: tabPanel("mesajlar", null),
          },
          {
            key: "sepetler",
            label: (
              <>
                <ShoppingOutlined /> Sepetler
              </>
            ),
            children: tabPanel("sepetler", null),
          },
          {
            key: "musteriler",
            label: (
              <>
                <TeamOutlined /> Müşteriler
              </>
            ),
            children: tabPanel("musteriler", null),
          },
          {
            key: "raporlar",
            label: (
              <>
                <BarChartOutlined /> Raporlar
              </>
            ),
            children: tabPanel("raporlar", null),
          },
          {
            key: "kullanici",
            label: (
              <>
                <UserOutlined /> Kullanıcı raporu
              </>
            ),
            children: tabPanel("kullanici", null),
          },
          {
            key: "ayarlar",
            label: (
              <>
                <SettingOutlined /> Ayarlar
              </>
            ),
            children: tabPanel("ayarlar", null),
          },
          {
            key: "pazarlama",
            label: (
              <>
                <TagOutlined /> Pazarlama
              </>
            ),
            children: tabPanel("pazarlama", null),
          },
        ]}
      />
    </PageContainer>
  );
}

export default function YonetimIsletmePage() {
  return (
    <Suspense fallback={null}>
      <IsletmePageInner />
    </Suspense>
  );
}
