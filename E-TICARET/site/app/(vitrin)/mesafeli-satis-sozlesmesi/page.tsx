import type { Metadata } from "next";
import VitrinShell from "@/components/vitrin/VitrinShell";
import { HAKKIMIZDA_PAGE_CSS } from "@/lib/vitrin/page-css";

export const metadata: Metadata = {
  title: "Mesafeli satış sözleşmesi · Equsto",
  description:
    "equsto.com mesafeli satış sözleşmesi. Satıcı Tepe Endüstriyel Dağcılık ve Cam Alüminyum Ltd. Şti.",
  alternates: { canonical: "https://equsto.com/mesafeli-satis-sozlesmesi" },
};

export default function MesafeliSatisSozlesmesiPage() {
  return (
    <VitrinShell bodyClass="eq-shop eq-legal" extraCss={HAKKIMIZDA_PAGE_CSS}>
      <main className="hk-main">
        <h1>Mesafeli satış sözleşmesi</h1>
        <h2>Madde 1 — Taraflar</h2>
        <p>
          <strong>1.1 Satıcı.</strong> Ünvan: Tepe Endüstriyel Dağcılık ve Cam Alüminyum Ltd. Şti. Adres: Çağlayan Mah.
          Fevzi Çakmak Cad. No: 67/B Kağıthane / İstanbul. Telefon: 0212 909 43 12. Vergi dairesi: Kağıthane. Vergi no:
          8391096745. E-posta: info@equsto.com. Satış kanalı: equsto.com.
        </p>
        <p id="eq-sozlesme-alici">
          <strong>1.2 Alıcı.</strong> Aşağıdaki bilgiler, alıcının sipariş formuna yazdığı veya yazacağı bilgilerdir.
        </p>
        <ul id="eq-sozlesme-alici-list">
          <li>
            <strong>Ad soyad:</strong> sipariş formunda girilecek
          </li>
          <li>
            <strong>Telefon:</strong> sipariş formunda girilecek
          </li>
          <li>
            <strong>E-posta:</strong> sipariş formunda girilecek
          </li>
          <li>
            <strong>Teslimat:</strong> sipariş formunda girilecek
          </li>
          <li>
            <strong>Fatura:</strong> sipariş formunda girilecek
          </li>
        </ul>
        <h2>Madde 2 — Konu</h2>
        <p>
          Alıcının equsto.com üzerinden sipariş verdiği ürünün satışı ve teslimi, 6502 sayılı Tüketicinin Korunması
          Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği çerçevesinde düzenlenir. Tacir veya ticari amaçla alımda
          ayrıca yazılı teklif şartları uygulanır.
        </p>
        <h2>Madde 3 — Sözleşme konusu ürün</h2>
        <p>
          Ürünün cinsi, markası, modeli, adedi, KDV hariç bedeli, KDV tutarı, KDV dahil bedeli ve ödeme şekli sipariş
          özetinde yazar. Havale bedeli sitedeki KDV dahil fiyattır. Kredi Kartı/ Banka Kartı ile ödemede bu fiyata %4,5 banka komisyonu
          eklenir ve tutar ödeme adımında ayrıca gösterilir. Sipariş tutarına kargo bedeli eklenmez.
        </p>
        <h2>Madde 4 — Genel hükümler</h2>
        <p>
          4.1 Alıcı, ürünün temel niteliklerini, satış fiyatını, ödeme şeklini ve teslim süresini ön bilgilendirmede
          okuduğunu ve elektronik ortamda onayladığını kabul eder.
        </p>
        <p>
          4.2 Ürün, ön bilgilendirmede yazılan süre içinde alıcının gösterdiği adrese teslim edilir. Süre
          kararlaştırılmamışsa teslim 30 günü aşmaz.
        </p>
        <p>
          4.3 Ürün alıcıdan başka bir kişiye teslim edilecekse, o kişinin teslimi haklı bir sebep olmaksızın
          reddetmesinden satıcı sorumlu değildir.
        </p>
        <p>
          4.4 Satıcı, ürünü sağlam, eksiksiz, siparişteki niteliğe uygun ve varsa garanti belgesi ile kullanım
          kılavuzuyla teslim eder.
        </p>
        <p>
          4.5 Bedel seçilen ödeme yolu ile tahsil edilmeden teslim yükümlülüğü doğmaz. Ödeme bankaca iptal edilirse
          satıcı teslimden kurtulur ve tahsil edilmiş tutarı iade eder.
        </p>
        <p>
          4.6 Teslimden sonra kartın, alıcının kusuru olmaksızın yetkisiz kullanımı nedeniyle banka bedeli satıcıya
          ödemezse, ürün alıcıya teslim edilmiş olmak kaydıyla 14 gün içinde satıcıya gönderilir. Bu gönderinin gideri
          alıcıya aittir.
        </p>
        <p>
          4.7 Mücbir sebep veya ulaşımın kesilmesi yüzünden süre tutulamazsa satıcı alıcıya bildirir. Alıcı siparişi
          iptal edebilir. İptalde tahsil edilen tutar 14 gün içinde iade edilir.
        </p>
        <p>4.8 Ayıplı üründe bildirim info@equsto.com adresine yapılır. Ayıp giderinin nakliyesi satıcıya aittir.</p>
        <h2>Madde 5 — Cayma hakkı</h2>
        <p>
          Alıcı, teslimattan itibaren 14 gün içinde cayma hakkını info@equsto.com adresine yazılı bildirerek
          kullanabilir. Ürün kullanılmamış ve Madde 6’ya aykırı düşmemiş olmalıdır. Bedel, ürün satıcıya ulaştıktan
          sonra 14 gün içinde aynı ödeme aracına iade edilir. Cayma nakliyesini satıcı karşılar.
        </p>
        <h2>Madde 6 — Cayma hakkının istisnaları</h2>
        <p>
          Alıcının isteğine göre hazırlanan, teslimden sonra ambalajı açılmış ve hijyen açısından iadeye uygun olmayan,
          montajı yapılmış ve söküldüğünde yeniden satılamayacak ürünlerde cayma hakkı kullanılamaz. Bu istisna
          siparişten önce ön bilgilendirmede yazılır.
        </p>
        <h2>Madde 7 — Yetkili merci</h2>
        <p>
          Tüketici işleminde, başvuru tarihindeki parasal sınırlara göre tüketici hakem heyetleri ile İstanbul tüketici
          mahkemeleri yetkilidir. Siparişin onaylanması, alıcının ön bilgilendirmeyi ve bu sözleşmeyi kabul ettiği
          anlamına gelir.
        </p>
        <p>
          <strong>Satıcı</strong>
          <br />
          Tepe Endüstriyel Dağcılık ve Cam Alüminyum Ltd. Şti.
        </p>
      </main>
    </VitrinShell>
  );
}
