/** Vitrin ürün adresi: /shop/{dept}/{slug}. Departman listesi sayılmaz. */

export function shopProductPath(raw: unknown): string | null {
  const text = String(raw ?? "").trim();
  if (!text || text === "whatsapp") return null;
  let path = text;
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      const host = url.hostname.replace(/^www\./i, "");
      if (host !== "equsto.com" && host !== "localhost") return null;
      path = url.pathname;
    } catch {
      return null;
    }
  }
  path = path.split("?")[0].split("#")[0];
  if (!path.startsWith("/")) return null;
  const parts = path.split("/").filter(Boolean);
  const shopAt = parts.indexOf("shop");
  if (shopAt < 0 || parts.length < shopAt + 3) return null;
  const dept = parts[shopAt + 1].toLowerCase();
  let slug = parts[shopAt + 2];
  try {
    slug = decodeURIComponent(slug);
  } catch {
    return null;
  }
  slug = slug.toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(dept)) return null;
  if (!/^[a-z0-9][a-z0-9+-]{0,120}$/.test(slug)) return null;
  return `/shop/${dept}/${slug}`;
}
