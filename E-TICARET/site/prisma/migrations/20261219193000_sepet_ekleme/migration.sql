-- Sepete eklenen ürün kayıtları
CREATE TABLE IF NOT EXISTS "SepetEkleme" (
    "id" TEXT NOT NULL,
    "cartKey" TEXT NOT NULL,
    "urunAd" TEXT NOT NULL DEFAULT '',
    "marka" TEXT NOT NULL DEFAULT '',
    "kod" TEXT NOT NULL DEFAULT '',
    "fiyat" TEXT NOT NULL DEFAULT '',
    "adet" INTEGER NOT NULL DEFAULT 1,
    "sepet" JSONB NOT NULL DEFAULT '[]',
    "uyeAd" TEXT NOT NULL DEFAULT '',
    "uyeMail" TEXT NOT NULL DEFAULT '',
    "uyeTel" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SepetEkleme_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SepetEkleme_createdAt_idx" ON "SepetEkleme"("createdAt");
CREATE INDEX IF NOT EXISTS "SepetEkleme_cartKey_idx" ON "SepetEkleme"("cartKey");
