"use client";

import React, { useMemo, useState } from "react";
import {
  BookA,
  Check,
  CheckSquare,
  Download,
  Palette,
  Printer,
  Search,
  Square,
} from "lucide-react";
import { SamLogo } from "@/components/brand/sam-logo";
import {
  buildCanvasSvgString,
  downloadCanvasAsPng,
  downloadCanvasAsSvg,
} from "@/lib/canvas/canvas-export";
import { sanitizeHrefUrl, sanitizeInlineHtml } from "@/lib/utils/cn";
import { compareSortOrder } from "@/lib/utils/fractional";
import type { SamBlock, SamCanvasBoardData, SamGlossaryData } from "@/types/workspace";

export interface PublicSharedItem {
  shareId: string;
  kind: "NOTE" | "CANVAS" | "GLOSSARY";
  title: string;
  blocks?: Array<
    Pick<
      SamBlock,
      "id" | "parentBlockId" | "sortOrder" | "type" | "html" | "plainText" | "props"
    >
  >;
  canvas?: SamCanvasBoardData;
  glossary?: SamGlossaryData;
  updatedAt: string;
}

export function SamSharedViewer({ item }: { item: PublicSharedItem }) {
  const [glossarySearch, setGlossarySearch] = useState("");
  const [exportingPng, setExportingPng] = useState(false);

  const blockTreeByParent = useMemo(() => {
    const raw = item.blocks ?? [];
    const existingIds = new Set(raw.map((b) => b.id));
    const map = new Map<string | null, typeof raw>();
    for (const blk of raw) {
      const key =
        blk.parentBlockId && existingIds.has(blk.parentBlockId)
          ? blk.parentBlockId
          : null;
      const list = map.get(key);
      if (list) list.push(blk);
      else map.set(key, [blk]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
    }
    return map;
  }, [item.blocks]);

  const canvasSvg = useMemo(() => {
    if (item.kind !== "CANVAS" || !item.canvas) return "";
    return buildCanvasSvgString({
      title: item.title,
      board: item.canvas,
      isDark: false,
    });
  }, [item.canvas, item.kind, item.title]);

  const filteredGlossary = useMemo(() => {
    const entries = item.glossary?.entries ?? [];
    const q = glossarySearch.trim().toLowerCase();
    return [...entries]
      .filter((e) =>
        !q
          ? true
          : e.term.toLowerCase().includes(q) ||
            e.definition.toLowerCase().includes(q) ||
            (e.category ?? "").toLowerCase().includes(q) ||
            (e.aliases ?? []).some((a) => a.toLowerCase().includes(q))
      )
      .sort((a, b) => a.term.localeCompare(b.term, "pt-BR"));
  }, [glossarySearch, item.glossary]);

  const updatedLabel = useMemo(() => {
    const dt = new Date(item.updatedAt);
    return Number.isFinite(dt.getTime())
      ? dt.toLocaleDateString("pt-BR", {
          day: "2-digit",
          month: "long",
          year: "numeric",
        })
      : "";
  }, [item.updatedAt]);

  const handleDownloadPng = async () => {
    if (!item.canvas) return;
    setExportingPng(true);
    try {
      await downloadCanvasAsPng({
        title: item.title,
        board: item.canvas,
        isDark: false,
      });
    } finally {
      setExportingPng(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#FAF5ED] text-[#1D1917] flex flex-col">
      <header className="sam-no-print border-b border-[#DFD3C3] bg-[#FFFDF9]/90 backdrop-blur-sm sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <SamLogo size={26} showWordmark={false} />
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate text-[#1D1917]">
                {item.title}
              </div>
              <div className="text-[10px] text-[#7E746B]">
                Somente leitura{updatedLabel ? ` · Atualizado em ${updatedLabel}` : ""}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {item.kind === "CANVAS" && item.canvas && (
              <>
                <button
                  type="button"
                  disabled={exportingPng}
                  onClick={handleDownloadPng}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#DFD3C3] bg-[#FFFDF9] hover:bg-[#F2EAE0] text-xs font-medium disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exportingPng ? "Gerando..." : "PNG"}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadCanvasAsSvg({
                      title: item.title,
                      board: item.canvas!,
                      isDark: false,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#DFD3C3] bg-[#FFFDF9] hover:bg-[#F2EAE0] text-xs font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>SVG</span>
                </button>
              </>
            )}
            {(item.kind === "NOTE" || item.kind === "GLOSSARY") && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#DFD3C3] bg-[#FFFDF9] hover:bg-[#F2EAE0] text-xs font-medium"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>PDF / Imprimir</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 md:px-8 py-8 md:py-12">
        {item.kind === "NOTE" && (
          <article className="space-y-4">
            <h1 className="font-serif text-3xl md:text-4xl font-bold text-[#181513] leading-tight">
              {item.title}
            </h1>
            <div className="space-y-2.5 text-[15px] leading-relaxed">
              {(() => {
                const renderSharedBlocks = (
                  parentId: string | null,
                  visited: Set<string> = new Set()
                ): React.ReactNode => {
                  const siblings = blockTreeByParent.get(parentId) ?? [];
                  let numIdx = 0;
                  return siblings.map((b) => {
                    if (visited.has(b.id)) return null;
                    const nextVisited = new Set(visited);
                    nextVisited.add(b.id);
                    if (b.type === "NUMBERED_LIST_ITEM") numIdx += 1;
                    else numIdx = 0;
                    const safeHtml = sanitizeInlineHtml(b.html || "");
                    const children = blockTreeByParent.get(b.id) ?? [];

                    if (b.type === "COLUMN_LIST") {
                      return (
                        <div
                          key={b.id}
                          className="my-3 grid grid-cols-1 md:grid-cols-2 gap-4"
                        >
                          {children.map((col) => (
                            <div key={col.id} className="space-y-2 min-w-0">
                              {renderSharedBlocks(col.id, nextVisited)}
                            </div>
                          ))}
                        </div>
                      );
                    }
                    if (b.type === "DIVIDER") {
                      return <hr key={b.id} className="my-5 border-[#DFD3C3]" />;
                    }
                    if (b.type === "IMAGE") {
                      const url = sanitizeHrefUrl(String(b.props?.url || ""));
                      if (url === "#") return null;
                      return (
                        <figure key={b.id} className="my-4 space-y-1">
                          <img
                            src={url}
                            alt={String(b.props?.caption || b.props?.fileName || "")}
                            className="max-w-full rounded-lg border border-[#DFD3C3]"
                          />
                          {b.props?.caption && (
                            <figcaption className="text-xs text-[#7E746B]">
                              {b.props.caption}
                            </figcaption>
                          )}
                        </figure>
                      );
                    }
                    if (b.type === "SIMPLE_TABLE" && Array.isArray(b.props?.tableRows)) {
                      const rows = b.props.tableRows as string[][];
                      return (
                        <div key={b.id} className="my-3 overflow-x-auto">
                          <table className="w-full border-collapse text-sm border border-[#DFD3C3]">
                            <tbody>
                              {rows.map((row, ri) => (
                                <tr key={ri} className={ri === 0 && b.props?.hasHeaderRow ? "bg-[#F2EAE0] font-semibold" : ""}>
                                  {row.map((cell, ci) => (
                                    <td key={ci} className="border border-[#DFD3C3] px-2.5 py-1.5">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    }
                    if (b.type === "EQUATION_BLOCK") {
                      return (
                        <div
                          key={b.id}
                          className="my-3 p-3 rounded-lg bg-[#F2EAE0] border border-[#DFD3C3] font-mono text-sm text-center"
                        >
                          {String(b.props?.latex ?? b.plainText ?? "")}
                        </div>
                      );
                    }
                    if (b.type === "PDF_EMBED" || b.type === "FILE_ATTACHMENT" || b.type === "WEB_BOOKMARK") {
                      const url = sanitizeHrefUrl(String(b.props?.url || ""));
                      const label = String(b.props?.bookmarkTitle || b.props?.fileName || b.plainText || url);
                      return (
                        <a
                          key={b.id}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block my-2 px-3 py-2 rounded-lg bg-[#F2EAE0] border border-[#DFD3C3] text-sm text-[#A82D26] underline break-all"
                        >
                          {label}
                        </a>
                      );
                    }

                    const body = (() => {
                      if (b.type === "HEADING_1" || b.type === "TOGGLE_HEADING_1") {
                        return (
                          <h2
                            className="font-serif text-2xl font-bold mt-6 text-[#181513]"
                            dangerouslySetInnerHTML={{ __html: safeHtml }}
                          />
                        );
                      }
                      if (b.type === "HEADING_2" || b.type === "TOGGLE_HEADING_2") {
                        return (
                          <h3
                            className="font-serif text-xl font-bold mt-5 text-[#181513]"
                            dangerouslySetInnerHTML={{ __html: safeHtml }}
                          />
                        );
                      }
                      if (
                        b.type === "HEADING_3" ||
                        b.type === "TOGGLE_HEADING_3" ||
                        b.type === "HEADING_4" ||
                        b.type === "HEADING_5" ||
                        b.type === "HEADING_6"
                      ) {
                        return (
                          <h4
                            className="font-serif text-lg font-semibold mt-4 text-[#181513]"
                            dangerouslySetInnerHTML={{ __html: safeHtml }}
                          />
                        );
                      }
                      if (b.type === "QUOTE") {
                        return (
                          <blockquote
                            className="pl-4 border-l-2 border-[#A82D26] italic text-[#4D453F]"
                            dangerouslySetInnerHTML={{ __html: safeHtml }}
                          />
                        );
                      }
                      if (b.type === "CALLOUT") {
                        return (
                          <div
                            className="p-3.5 rounded-lg bg-[#F2EAE0] border border-[#DFD3C3] text-sm"
                            dangerouslySetInnerHTML={{ __html: safeHtml }}
                          />
                        );
                      }
                      if (b.type === "TASK_ITEM") {
                        const checked = Boolean(b.props?.checked);
                        return (
                          <div className="flex items-start gap-2">
                            {checked ? (
                              <CheckSquare className="w-4 h-4 mt-1 text-[#A82D26] shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 mt-1 text-[#7E746B] shrink-0" />
                            )}
                            <div
                              className={checked ? "line-through opacity-65" : ""}
                              dangerouslySetInnerHTML={{ __html: safeHtml }}
                            />
                          </div>
                        );
                      }
                      if (b.type === "BULLETED_LIST_ITEM") {
                        return (
                          <div className="flex items-start gap-2 pl-2">
                            <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[#7E746B] shrink-0" />
                            <div dangerouslySetInnerHTML={{ __html: safeHtml }} />
                          </div>
                        );
                      }
                      if (b.type === "NUMBERED_LIST_ITEM") {
                        return (
                          <div className="flex items-start gap-2 pl-2">
                            <span className="text-sm font-medium text-[#7E746B] min-w-[20px]">
                              {numIdx}.
                            </span>
                            <div dangerouslySetInnerHTML={{ __html: safeHtml }} />
                          </div>
                        );
                      }
                      if (b.type === "CODE_BLOCK") {
                        return (
                          <pre className="p-3.5 rounded-lg bg-[#1D1917] text-[#F2EAE0] text-xs overflow-x-auto font-mono">
                            <code>{b.plainText}</code>
                          </pre>
                        );
                      }
                      return (
                        <p
                          className="whitespace-pre-wrap"
                          dangerouslySetInnerHTML={{ __html: safeHtml || "&nbsp;" }}
                        />
                      );
                    })();

                    if (children.length > 0) {
                      return (
                        <div key={b.id} className="space-y-2">
                          {body}
                          <div className="pl-5 border-l border-[#DFD3C3] space-y-2">
                            {renderSharedBlocks(b.id, nextVisited)}
                          </div>
                        </div>
                      );
                    }
                    return <React.Fragment key={b.id}>{body}</React.Fragment>;
                  });
                };
                return renderSharedBlocks(null);
              })()}
            </div>
          </article>
        )}

        {item.kind === "CANVAS" && item.canvas && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-[#7E746B]">
              <Palette className="w-4 h-4 text-[#A82D26]" />
              <span>Quadro visual (somente leitura)</span>
            </div>
            <div
              className="rounded-xl border border-[#DFD3C3] bg-[#FFFDF9] overflow-auto p-3 shadow-xs"
              dangerouslySetInnerHTML={{ __html: canvasSvg }}
            />
          </div>
        )}

        {item.kind === "GLOSSARY" && item.glossary && (
          <div className="space-y-5">
            <header className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F2EAE0] border border-[#DFD3C3] text-xs text-[#4D453F]">
                <BookA className="w-3.5 h-3.5 text-[#7C3AED]" />
                <span>Glossário · {item.glossary.entries.length} termos</span>
              </div>
              <h1 className="font-serif text-3xl md:text-4xl font-bold text-[#181513]">
                {item.title}
              </h1>
              {item.glossary.description && (
                <p className="text-sm text-[#6F665E]">
                  {item.glossary.description}
                </p>
              )}
            </header>

            <div className="relative sam-no-print">
              <Search className="w-4 h-4 text-[#7E746B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={glossarySearch}
                onChange={(e) => setGlossarySearch(e.target.value)}
                placeholder="Buscar termo ou definição..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#FFFDF9] border border-[#DFD3C3] text-sm focus:outline-none focus:border-[#A82D26]"
              />
            </div>

            <div className="space-y-2.5">
              {filteredGlossary.length === 0 ? (
                <p className="text-sm text-[#7E746B] text-center py-8">
                  Nenhum termo encontrado para &ldquo;{glossarySearch}&rdquo;.
                </p>
              ) : (
              filteredGlossary.map((e) => (
                <div
                  key={e.id}
                  className="rounded-xl bg-[#FFFDF9] border border-[#DFD3C3] p-4 space-y-1.5 break-inside-avoid"
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-serif text-lg font-bold text-[#181513]">
                      {e.term}
                    </h3>
                    {e.category && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#F2EAE0] border border-[#DFD3C3] text-[#4D453F]">
                        {e.category}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[#4D453F] whitespace-pre-wrap leading-relaxed">
                    {e.definition}
                  </p>
                  {e.aliases && e.aliases.length > 0 && (
                    <div className="text-[11px] text-[#7E746B]">
                      Variações: {e.aliases.join(", ")}
                    </div>
                  )}
                </div>
              )))}
            </div>
          </div>
        )}
      </main>

      <footer className="sam-no-print border-t border-[#DFD3C3] py-4 text-center text-[11px] text-[#7E746B]">
        <span className="inline-flex items-center gap-1">
          <Check className="w-3 h-3 text-[#A82D26]" />
          Compartilhado via <strong>SAM — Sistema de Anotações e Mapeamento</strong>
        </span>
      </footer>
    </div>
  );
}
