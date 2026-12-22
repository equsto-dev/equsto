/** Vitrinde gizlenen katalog satırları. Kayıt silinmez; site_gizli veya marka kuralı yeter. */

const HIDDEN_BRANDS = new Set(["victoria arduino"]);

function foldBrand(value: unknown): string {
  return String(value || "")
    .trim()
    .toLocaleLowerCase("tr");
}

export function isSiteHiddenProduct(
  row: Record<string, unknown> | null | undefined,
): boolean {
  if (!row) return false;
  if (row.site_gizli === true) return true;
  if (HIDDEN_BRANDS.has(foldBrand(row.brand))) return true;
  const id = String(row.id || "")
    .trim()
    .toLowerCase();
  return id.startsWith("victoria-arduino__");
}
