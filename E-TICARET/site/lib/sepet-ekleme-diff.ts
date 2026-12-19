import { normalizeShopCartItems, type ShopCartLine } from "@/lib/shop-cart";

export function sepetEklenenSatirlar(before: unknown, after: unknown): ShopCartLine[] {
  const prev = new Map(
    normalizeShopCartItems(before).map((it) => [String(it.id || ""), it]),
  );
  const added: ShopCartLine[] = [];
  for (const it of normalizeShopCartItems(after)) {
    const oldQty = prev.get(String(it.id || ""))?.q ?? 0;
    const qty = it.q ?? 1;
    if (qty > oldQty) added.push({ ...it, q: qty - oldQty });
  }
  return added;
}
