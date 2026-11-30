import type { Metadata } from "next";
import VitrinShell from "@/components/vitrin/VitrinShell";
import { DistanceSaleSeller } from "@/components/vitrin/DistanceSaleSeller";
import { HAKKIMIZDA_PAGE_CSS } from "@/lib/vitrin/page-css";

export const metadata: Metadata = {
  title: "Ön bilgilendirme formu · Equsto",
  description:
    "equsto.com mesafeli satış ön bilgilendirme formu. Satıcı Tepe Endüstriyel Dağcılık ve Cam Alüminyum Ltd. Şti.",
  alternates: { canonical: "https://equsto.com/on-bilgilendirme" },
};

export default function OnBilgilendirmePage() {
  return (
    <VitrinShell bodyClass="eq-shop eq-legal" extraCss={HAKKIMIZDA_PAGE_CSS}>
      <main className="hk-main">
        <h1>Ön bilgilendirme formu</h1>
        <p className="hk-lead">
          Bu form, sipariş onayından önce 6502 sayılı Kanun ve Mesafeli Sözleşmeler Yönetmeliği uyarınca alıcıya
          sunulur. Satış equsto.com üzerinden yapılır.
        </p>
        <DistanceSaleSeller />
        <h2>Teslimat ve bedel</h2>
        <p>
          Ürün bedeli sipariş özetinde KDV hariç, KDV ve KDV dahil olarak yazılır. Havale ile ödeme bu KDV dahil
          fiyattır. Kredi Kartı/ Banka Kartı ile ödemede aynı fiyata %4,5 banka komisyonu eklenir; komisyon tutarı ödeme adımında ayrıca
          gösterilir. Sipariş tutarına kargo bedeli eklenmez. Stoktaki ürünler 4–8 iş günü içinde yola çıkar. Üretim veya ithal kalemlerde süre, siparişten önce
          yazılan teklif süresidir. Süre ayrıca kararlaştırılmamışsa teslim 30 günü aşmaz.
        </p>
        <h2>Cayma</h2>
        <p>
          Tüketici, teslimattan itibaren 14 gün içinde info@equsto.com adresine yazarak cayabilir. Ürün kullanılmamış
          ve yeniden satılabilir olmalıdır. Cayma nakliyesini satıcı karşılar. Bedel, ürün satıcıya ulaştıktan sonra 14
          gün içinde aynı ödeme yoluna iade edilir. Özel üretim, montajı yapılmış ve hijyen nedeniyle geri
          alınamayacak ekipmanda cayma hakkı yoktur.
        </p>
      </main>
    </VitrinShell>
  );
}
