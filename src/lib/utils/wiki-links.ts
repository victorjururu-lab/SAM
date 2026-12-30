import type { SamPage } from "@/types/workspace";
import { escapeHtml } from "@/lib/utils/cn";

/**
 * Encontra uma nota ativa no cofre atual pelo Título exato ou por qualquer Apelido (Alias).
 */
export function findNoteByTitleOrAlias(
  term: string,
  pages: SamPage[]
): SamPage | undefined {
  const clean = term.trim().toLowerCase();
  if (!clean) return undefined;

  return pages.find((p) => {
    if (p.isInTrash || p.kind === "FOLDER") return false;
    if (p.title.trim().toLowerCase() === clean) return true;
    return (p.aliases ?? []).some((al) => al.trim().toLowerCase() === clean);
  });
}

/**
 * Gera um hyperlink HTML `<a>` real, destacado e clicável para conectar notas dentro do editor.
 * Funciona tanto para notas já existentes (`pageId`) quanto para links `[[Nova Nota]]` que criam
 * a nota automaticamente ao serem clicados.
 */
export function buildWikiHyperlinkHtml(params: {
  pageId?: string | null;
  targetTitle?: string;
  displayText: string;
  icon?: string | null;
}): string {
  const safeDisplay = escapeHtml(params.displayText);
  const safeTargetTitle = escapeHtml((params.targetTitle || params.displayText).trim());

  if (params.pageId) {
    const safePageId = escapeHtml(params.pageId);
    return `<a href="#note-${safePageId}" data-wiki-page="${safePageId}" data-wiki-title="${safeTargetTitle}" contenteditable="false" title="Clique para abrir a nota (Ctrl+Clique abre em nova aba)" class="sam-wiki-link inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded bg-sam-accent-soft hover:bg-sam-accent text-sam-accent hover:text-white underline decoration-sam-accent/60 underline-offset-2 font-medium cursor-pointer transition-colors select-none text-[0.93em]">${safeDisplay}</a>`;
  }

  // Caso a nota ainda não exista, cria um link clicável pontilhado que cria e abre a nota ao clicar
  return `<a href="#create-note" data-wiki-create="${safeTargetTitle}" contenteditable="false" title="Clique para criar e abrir a nota &quot;${safeTargetTitle}&quot;" class="sam-wiki-link inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded bg-sam-subtle hover:bg-sam-accent text-sam-accent hover:text-white underline decoration-dashed decoration-sam-accent/70 underline-offset-2 font-medium cursor-pointer transition-colors select-none text-[0.93em]">${safeDisplay}</a>`;
}

/**
 * Converte todas as ocorrências de `[[Nome da Nota]]` ou `[[Nome da Nota|Texto]]`
 * em um HTML em hyperlinks `<a>` clicáveis reais.
 */
export function convertBracketLinksToHyperlinks(
  html: string,
  pages: SamPage[]
): { changed: boolean; html: string } {
  if (!html.includes("[[") || !html.includes("]]")) {
    return { changed: false, html };
  }

  let changed = false;
  const nextHtml = html.replace(
    /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g,
    (_full, rawTarget, rawLabel) => {
      const targetName = unescapeBasicHtmlEntities(String(rawTarget)).trim();
      const label = unescapeBasicHtmlEntities(String(rawLabel ?? rawTarget)).trim();
      if (!targetName) return _full;

      changed = true;
      const found = findNoteByTitleOrAlias(targetName, pages);
      if (found) {
        return buildWikiHyperlinkHtml({
          pageId: found.id,
          targetTitle: found.title,
          displayText: label,
          icon: null,
        });
      }
      return buildWikiHyperlinkHtml({
        pageId: null,
        targetTitle: targetName,
        displayText: label,
      });
    }
  );

  return { changed, html: nextHtml };
}

function unescapeBasicHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/**
 * Converte hyperlinks internos `<a data-wiki-title="...">` de volta para `[[Título]]`
 * ao exportar ou alternar para o modo Markdown (`.md`).
 */
export function htmlToMarkdownPreservingWikiLinks(html: string): string {
  if (!html) return "";
  return html
    .replace(
      /<(a|span)[^>]*data-wiki-title="([^"]+)"[^>]*>[\s\S]*?<\/\1>/gi,
      (_m, _tag, title) => `[[${unescapeBasicHtmlEntities(title)}]]`
    )
    .replace(
      /<(a|span)[^>]*data-wiki-create="([^"]+)"[^>]*>[\s\S]*?<\/\1>/gi,
      (_m, _tag, title) => `[[${unescapeBasicHtmlEntities(title)}]]`
    );
}

