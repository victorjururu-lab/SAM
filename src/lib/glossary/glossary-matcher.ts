import type {
  CanvasColorKey,
  SamBlock,
  SamCanvasBoardData,
  SamGlossaryData,
  SamGlossaryEntry,
  SamPage,
} from "@/types/workspace";

export const GLOSSARY_COLOR_STYLES: Record<
  CanvasColorKey,
  {
    label: string;
    underline: string;
    bg: string;
    text: string;
    dot: string;
    badge: string;
  }
> = {
  default: {
    label: "Padrão",
    underline: "decoration-sam-accent/70",
    bg: "bg-sam-accent-soft/45 hover:bg-sam-accent-soft/80",
    text: "text-sam-ink-primary",
    dot: "#8b8580",
    badge: "bg-sam-subtle text-sam-ink-secondary border-sam-border",
  },
  rose: {
    label: "Vermelho",
    underline: "decoration-rose-500/80",
    bg: "bg-rose-500/10 hover:bg-rose-500/20",
    text: "text-rose-700 dark:text-rose-300",
    dot: "#f05a5a",
    badge: "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30",
  },
  amber: {
    label: "Âmbar",
    underline: "decoration-amber-500/80",
    bg: "bg-amber-500/12 hover:bg-amber-500/22",
    text: "text-amber-800 dark:text-amber-300",
    dot: "#f59e0b",
    badge: "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30",
  },
  emerald: {
    label: "Verde",
    underline: "decoration-emerald-500/80",
    bg: "bg-emerald-500/10 hover:bg-emerald-500/20",
    text: "text-emerald-800 dark:text-emerald-300",
    dot: "#10b981",
    badge: "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 border-emerald-500/30",
  },
  teal: {
    label: "Turquesa",
    underline: "decoration-teal-500/80",
    bg: "bg-teal-500/10 hover:bg-teal-500/20",
    text: "text-teal-800 dark:text-teal-300",
    dot: "#14b8a6",
    badge: "bg-teal-500/12 text-teal-800 dark:text-teal-300 border-teal-500/30",
  },
  violet: {
    label: "Violeta",
    underline: "decoration-violet-500/80",
    bg: "bg-violet-500/10 hover:bg-violet-500/20",
    text: "text-violet-800 dark:text-violet-300",
    dot: "#8b5cf6",
    badge: "bg-violet-500/12 text-violet-800 dark:text-violet-300 border-violet-500/30",
  },
  cobalt: {
    label: "Cobalto",
    underline: "decoration-blue-500/80",
    bg: "bg-blue-500/10 hover:bg-blue-500/20",
    text: "text-blue-800 dark:text-blue-300",
    dot: "#3b82f6",
    badge: "bg-blue-500/12 text-blue-800 dark:text-blue-300 border-blue-500/30",
  },
};

export interface ResolvedGlossaryEntry {
  glossaryPageId: string;
  glossaryTitle: string;
  entry: SamGlossaryEntry;
  effectiveColor: CanvasColorKey;
}

export interface GlossaryLookupIndex {
  entries: ResolvedGlossaryEntry[];
  regex: RegExp | null;
  exactMap: Map<string, ResolvedGlossaryEntry>;
  lowerMap: Map<string, ResolvedGlossaryEntry>;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compila todos os glossários ativos (fora da lixeira) em um índice rápido com regex
 * Unicode-safe que respeita limites de palavra e prioriza expressões compostas mais longas.
 */
export function buildGlossaryLookup(
  pages: SamPage[],
  glossaries?: Record<string, SamGlossaryData>
): GlossaryLookupIndex {
  const entries: ResolvedGlossaryEntry[] = [];
  const exactMap = new Map<string, ResolvedGlossaryEntry>();
  const lowerMap = new Map<string, ResolvedGlossaryEntry>();
  const seenKeys = new Set<string>();
  const patterns: string[] = [];

  if (!glossaries) {
    return { entries, regex: null, exactMap, lowerMap };
  }

  const activeGlossaries = pages.filter(
    (p) => !p.isInTrash && p.kind === "GLOSSARY"
  );

  for (const gPage of activeGlossaries) {
    const gData = glossaries[gPage.id];
    if (!gData || !Array.isArray(gData.entries)) continue;
    const defaultColor: CanvasColorKey = gData.accentColor ?? "violet";

    for (const entry of gData.entries) {
      const mainTerm = (entry.term ?? "").trim();
      if (!mainTerm) continue;

      const resolved: ResolvedGlossaryEntry = {
        glossaryPageId: gPage.id,
        glossaryTitle: gPage.title || "Glossário",
        entry,
        effectiveColor: entry.color ?? defaultColor,
      };
      entries.push(resolved);

      const candidates = [
        mainTerm,
        ...(entry.aliases ?? []).map((a) => a.trim()).filter(Boolean),
      ];
      for (const cand of candidates) {
        if (cand.length < 2) continue;
        if (entry.caseSensitive) {
          if (!exactMap.has(cand)) exactMap.set(cand, resolved);
        } else {
          const lk = cand.toLowerCase();
          if (!lowerMap.has(lk)) lowerMap.set(lk, resolved);
        }
        const dedupKey = entry.caseSensitive ? `S:${cand}` : `I:${cand.toLowerCase()}`;
        if (!seenKeys.has(dedupKey)) {
          seenKeys.add(dedupKey);
          patterns.push(cand);
        }
      }
    }
  }

  if (patterns.length === 0) {
    return { entries, regex: null, exactMap, lowerMap };
  }

  // Ordena do maior para o menor para que "Mar de Cinzas" vença "Cinzas"
  patterns.sort((a, b) => b.length - a.length);
  const alt = patterns.map(escapeRegExp).join("|");
  let regex: RegExp | null = null;
  try {
    regex = new RegExp(`(?<![\\p{L}\\p{N}_])(${alt})(?![\\p{L}\\p{N}_])`, "giu");
  } catch {
    regex = new RegExp(`\\b(${alt})\\b`, "gi");
  }

  return { entries, regex, exactMap, lowerMap };
}

export function resolveGlossaryHit(
  matchedText: string,
  index: GlossaryLookupIndex
): ResolvedGlossaryEntry | null {
  const exact = index.exactMap.get(matchedText);
  if (exact) return exact;
  return index.lowerMap.get(matchedText.toLowerCase()) ?? null;
}

export interface GlossaryTextSegment {
  text: string;
  match?: ResolvedGlossaryEntry;
}

export function splitTextByGlossary(
  text: string,
  index: GlossaryLookupIndex
): GlossaryTextSegment[] {
  if (!text || !index.regex) return [{ text }];

  const segments: GlossaryTextSegment[] = [];
  index.regex.lastIndex = 0;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  let guard = 0;

  while ((m = index.regex.exec(text)) !== null && guard++ < 400) {
    const start = m.index;
    const raw = m[1] ?? m[0];
    const resolved = resolveGlossaryHit(raw, index);
    if (!resolved) {
      if (m[0].length === 0) index.regex.lastIndex++;
      continue;
    }
    if (start > lastIdx) {
      segments.push({ text: text.slice(lastIdx, start) });
    }
    segments.push({ text: raw, match: resolved });
    lastIdx = start + raw.length;
    if (m[0].length === 0) index.regex.lastIndex++;
  }

  if (lastIdx < text.length) {
    segments.push({ text: text.slice(lastIdx) });
  }
  return segments.length > 0 ? segments : [{ text }];
}

/** Encontra quais termos de glossários aparecem em um texto (para RAG e contexto da IA). */
export function findGlossaryEntriesInText(
  text: string,
  index: GlossaryLookupIndex,
  maxItems = 15
): ResolvedGlossaryEntry[] {
  if (!text || !index.regex) return [];
  const found = new Map<string, ResolvedGlossaryEntry>();
  index.regex.lastIndex = 0;
  let m: RegExpExecArray | null;
  let guard = 0;
  while ((m = index.regex.exec(text)) !== null && guard++ < 400) {
    const resolved = resolveGlossaryHit(m[1] ?? m[0], index);
    if (resolved) {
      const key = `${resolved.glossaryPageId}::${resolved.entry.id}`;
      if (!found.has(key)) {
        found.set(key, resolved);
        if (found.size >= maxItems) break;
      }
    }
    if (m[0].length === 0) index.regex.lastIndex++;
  }
  return Array.from(found.values());
}

/** Conta em quais notas/quadros um termo específico aparece. */
export function findPagesUsingGlossaryEntry(
  entry: SamGlossaryEntry,
  pages: SamPage[],
  blocks: SamBlock[],
  canvases?: Record<string, SamCanvasBoardData>
): Array<{ pageId: string; title: string; kind: SamPage["kind"] }> {
  const terms = [
    entry.term.trim(),
    ...(entry.aliases ?? []).map((a) => a.trim()).filter(Boolean),
  ].filter((t) => t.length >= 2);
  if (terms.length === 0) return [];

  const alt = terms.sort((a, b) => b.length - a.length).map(escapeRegExp).join("|");
  const flags = entry.caseSensitive ? "u" : "iu";
  let re: RegExp;
  try {
    re = new RegExp(`(?<![\\p{L}\\p{N}_])(${alt})(?![\\p{L}\\p{N}_])`, flags);
  } catch {
    re = new RegExp(`\\b(${alt})\\b`, entry.caseSensitive ? "" : "i");
  }

  const hits: Array<{ pageId: string; title: string; kind: SamPage["kind"] }> = [];
  const blocksByPage = new Map<string, string[]>();
  for (const b of blocks) {
    if (!b.plainText) continue;
    const arr = blocksByPage.get(b.pageId) ?? [];
    arr.push(b.plainText);
    blocksByPage.set(b.pageId, arr);
  }

  for (const p of pages) {
    if (p.isInTrash || p.kind === "FOLDER" || p.kind === "GLOSSARY") continue;
    let matched = false;
    if (p.kind === "CANVAS") {
      const board = canvases?.[p.id];
      if (board) {
        matched = board.nodes.some(
          (n) => (n.title && re.test(n.title)) || (n.text && re.test(n.text))
        );
      }
    } else {
      const lines = blocksByPage.get(p.id);
      if (lines) {
        matched = lines.some((ln) => re.test(ln));
      }
    }
    if (matched) {
      hits.push({ pageId: p.id, title: p.title || "Sem título", kind: p.kind });
    }
  }
  return hits;
}

/** Faz parsing de texto em lote no formato `Termo: Definição` ou `Termo - Definição` (um por linha). */
export function parseGlossaryBulkText(raw: string): Array<{
  term: string;
  definition: string;
  category?: string;
}> {
  const results: Array<{ term: string; definition: string; category?: string }> = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const sepMatch = trimmed.match(/^([^:=—–-]{1,80}?)\s*(?::|=|—|–| - )\s*(.+)$/);
    if (!sepMatch) continue;
    let term = sepMatch[1].trim();
    const definition = sepMatch[2].trim();
    let category: string | undefined;
    const catMatch = term.match(/^(.+?)\s*\[([^\]]+)\]$/);
    if (catMatch) {
      term = catMatch[1].trim();
      category = catMatch[2].trim();
    }
    if (term && definition) {
      results.push({ term, definition, category });
    }
  }
  return results;
}
