import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function generateId(prefix = "sam"): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36).slice(-5);
  return `${prefix}_${time}${rand}`;
}

export function stripHtmlToText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function simpleHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export function escapeHtml(input: string): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Garante que links clicáveis (`<a href>`) nunca executem `javascript:`, `vbscript:` ou `data:text/html`.
 */
export function sanitizeHrefUrl(raw?: string | null): string {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "#";
  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("sam-local-media://") ||
    /^https?:\/\//i.test(trimmed) ||
    /^mailto:/i.test(trimmed) ||
    /^tel:/i.test(trimmed) ||
    /^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }
  return "#";
}

/**
 * Remove scripts, iframes, manipuladores de evento (`on*=`), `srcdoc` e URLs `javascript:`
 * antes de injetar HTML editável (`innerHTML` / `dangerouslySetInnerHTML`),
 * preservando negrito, itálico, código e links seguros.
 */
export function sanitizeInlineHtml(raw?: string | null): string {
  let clean = String(raw ?? "");
  if (!clean) return "";
  // Loop até ponto fixo (máx. 4 passadas) para neutralizar tags aninhadas como <scr<script>ipt>
  for (let pass = 0; pass < 4; pass++) {
    const prev = clean;
    clean = clean
      .replace(
        /<(script|iframe|object|embed|style|svg|math|form|meta|link|base)\b[^>]*>[\s\S]*?<\/\1>/gi,
        ""
      )
      .replace(
        /<\/?(script|iframe|object|embed|style|svg|math|form|meta|link|base)\b[^>]*\/?>/gi,
        ""
      )
      .replace(/(?:[\s/]+)on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, " ")
      .replace(/(?:[\s/]+)srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, " ")
      .replace(
        /(?:[\s/]+)(href|src)\s*=\s*(?:"[\s\x00-\x1f]*(?:javascript|vbscript|data\s*:\s*text\/html)[^"]*"|'[\s\x00-\x1f]*(?:javascript|vbscript|data\s*:\s*text\/html)[^']*'|[\s\x00-\x1f]*(?:javascript|vbscript|data\s*:\s*text\/html)[^\s>]*)/gi,
        ' $1="#"'
      );
    if (clean === prev) break;
  }
  return clean;
}

/** Formata uma data no fuso horário LOCAL como `YYYY-MM-DD` (evita virar "amanhã" após 21h BRT em UTC) */
export function formatLocalIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Copia texto de forma confiável em PC e celular (com fallback para `execCommand`) */
export async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Cai para fallback abaixo em navegadores/contextos restritos
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
