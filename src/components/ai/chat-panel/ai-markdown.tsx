"use client";

import React from "react";
import { sanitizeHrefUrl } from "@/lib/utils/cn";

/**
 * Renderizador leve de Markdown para as respostas do Assistente SAM:
 * suporta títulos, listas, tabelas comparativas, blocos de código, links seguros, negrito, itálico e código inline.
 */
function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex =
    /(\[[^\]\n]+\]\([^)\s]+\)|\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\s][^*\n]*?\*|(?<![\wÀ-ÿ])_[^_\s][^_\n]*?_(?![\wÀ-ÿ]))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;

  while ((m = regex.exec(text))) {
    if (m.index > last) tokens.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("[")) {
      const linkMatch = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const safeHref = sanitizeHrefUrl(linkMatch[2]);
        tokens.push(
          <a
            key={k++}
            href={safeHref}
            target={safeHref.startsWith("http") ? "_blank" : undefined}
            rel={safeHref.startsWith("http") ? "noopener noreferrer" : undefined}
            className="text-sam-accent underline decoration-sam-accent/50 hover:decoration-sam-accent break-words"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        tokens.push(tok);
      }
    } else if (tok.startsWith("**")) {
      tokens.push(
        <strong key={k++} className="font-semibold text-sam-ink-primary">
          {tok.slice(2, -2)}
        </strong>
      );
    } else if (tok.startsWith("`")) {
      tokens.push(
        <code
          key={k++}
          className="px-1 py-0.5 rounded bg-sam-subtle text-[0.9em] font-mono text-sam-accent"
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else {
      tokens.push(
        <em key={k++} className="italic text-sam-ink-secondary">
          {tok.slice(1, -1)}
        </em>
      );
    }
    last = m.index + tok.length;
  }
  if (last < text.length) tokens.push(text.slice(last));
  return tokens;
}

export function AiMarkdown({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Bloco de código cercado (```lang ... ```)
    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith("```")) {
        i++;
      }
      blocks.push(
        <div
          key={key++}
          className="my-2 rounded-lg border border-sam-border bg-sam-canvas/90 overflow-hidden"
        >
          {lang && (
            <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-sam-ink-muted border-b border-sam-border bg-sam-subtle/50">
              {lang}
            </div>
          )}
          <pre className="p-2.5 overflow-x-auto text-[11.5px] leading-relaxed font-mono text-sam-ink-primary">
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>
      );
      continue;
    }

    // Tabela Markdown
    if (
      line.trim().startsWith("|") &&
      i + 1 < lines.length &&
      /^\|\s*[-:]+/.test(lines[i + 1].trim())
    ) {
      const header = line
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim());
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(
          lines[i]
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((c) => c.trim())
        );
        i++;
      }
      blocks.push(
        <div key={key++} className="overflow-x-auto my-2 rounded-lg border border-sam-border">
          <table className="w-full text-[12px] border-collapse">
            <thead className="bg-sam-subtle/70">
              <tr>
                {header.map((h, hi) => (
                  <th
                    key={hi}
                    className="text-left px-2 py-1.5 font-semibold border-b border-sam-border"
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b border-sam-border/50 last:border-b-0">
                  {r.map((cell, ci) => (
                    <td key={ci} className="px-2 py-1.5 align-top">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Subtítulo (H1–H6)
    if (/^#{1,6}\s+/.test(line.trim())) {
      const txt = line.trim().replace(/^#{1,6}\s+/, "");
      blocks.push(
        <div key={key++} className="font-semibold text-sam-ink-primary mt-2 mb-1">
          {renderInline(txt)}
        </div>
      );
      i++;
      continue;
    }

    // Citação
    if (line.trim().startsWith("> ")) {
      blocks.push(
        <div
          key={key++}
          className="pl-2.5 border-l-2 border-sam-ai/60 text-sam-ink-secondary my-1"
        >
          {renderInline(line.trim().slice(2))}
        </div>
      );
      i++;
      continue;
    }

    // Lista numerada
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={key++} className="space-y-1 my-1 pl-4 list-decimal marker:text-sam-ai/80">
          {items.map((it, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(it)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Lista com marcadores
    if (/^\s*[-•*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-•*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-•*]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={key++} className="space-y-1 my-1 pl-3.5 list-disc marker:text-sam-ai/80">
          {items.map((it, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(it)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (!line.trim()) {
      blocks.push(<div key={key++} className="h-1.5" />);
      i++;
      continue;
    }

    blocks.push(
      <p key={key++} className="leading-relaxed">
        {renderInline(line)}
      </p>
    );
    i++;
  }

  return <div className="space-y-0.5">{blocks}</div>;
}
