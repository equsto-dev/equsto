-- Mesaj kaydına sepet anlık görüntüsü
ALTER TABLE "Musteri" ADD COLUMN IF NOT EXISTS "sepet" JSONB NOT NULL DEFAULT '[]';
