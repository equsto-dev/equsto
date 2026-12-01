import type { ReactNode } from "react";

const URL_RE = /(https?:\/\/[^\s<>"']+)/gi;
const ORDER_RE = /\b(EQ-\d{8}-\d+)\b/gi;
const CART_LINE_RE =
  /^(\s*)(\d+)\.\s+(.+?)(\s+—\s+.+\s*$)/;

function orderPanelHref(no: string): string {
  return `https://equsto.com/yonetim/isletme?tab=siparisler&siparis=${encodeURIComponent(no)}`;
}

function productSearchHref(name: string): string {
  const q = String(name || "").trim();
  if (!q) return "https://equsto.com/arama";
  return `https://equsto.com/arama?q=${encodeURIComponent(q)}`;
}

function linkifyChunk(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const re = new RegExp(`${URL_RE.source}|${ORDER_RE.source}`, "gi");
  let last = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const token = m[0];
    const isUrl = /^https?:\/\//i.test(token);
    const href = isUrl ? token : orderPanelHref(token);
    nodes.push(
      <a
        key={`${keyPrefix}-${n++}`}
        href={href}
        target="_blank"
        rel="noreferrer"
        style={{ color: "#0958d9", textDecoration: "underline", wordBreak: "break-all" }}
      >
        {token}
      </a>,
    );
    last = m.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/** Yönetim paneli mesaj / not gövdesi: URL, sipariş no ve sepet ürün satırlarını tıklanır yap. */
export function linkifyAdminText(raw: string): ReactNode {
  const text = String(raw || "");
  if (!text.trim()) return text;
  const lines = text.split("\n");
  const out: ReactNode[] = [];
  lines.forEach((line, idx) => {
    if (idx > 0) out.push("\n");
    const cart = line.match(CART_LINE_RE);
    if (cart) {
      const [, lead, num, name, rest] = cart;
      out.push(lead, `${num}. `);
      out.push(
        <a
          key={`p-${idx}`}
          href={productSearchHref(name)}
          target="_blank"
          rel="noreferrer"
          style={{ color: "#0958d9", textDecoration: "underline" }}
        >
          {name}
        </a>,
      );
      out.push(...linkifyChunk(rest, `r-${idx}`));
      return;
    }
    out.push(...linkifyChunk(line, `l-${idx}`));
  });
  return out;
}
