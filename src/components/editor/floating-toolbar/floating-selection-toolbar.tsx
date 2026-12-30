"use client";

import React, { useEffect, useState } from "react";
import katex from "katex";
import {
  Bold,
  Code,
  Combine,
  Copy,
  Highlighter,
  Italic,
  Link2,
  MessageSquarePlus,
  Palette,
  Sigma,
  Sparkles,
  Strikethrough,
  Trash2,
  Underline,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { samPrompt } from "@/stores/dialog-store";
import { copyTextSafely, escapeHtml, sanitizeHrefUrl } from "@/lib/utils/cn";

interface FloatingToolbarProps {
  position: { top: number; left: number } | null;
  blockId: string | null;
  multiBlockIds?: string[];
  mergeableBlockCount?: number;
  pageId: string;
  selectedText: string;
  onOpenInlineAi: () => void;
  onAfterFormat: () => void;
  onMergeSelectedBlocks?: () => void;
  onDeleteSelectedBlocks?: () => void;
}

const TEXT_COLORS = [
  { label: "Padrão", hex: "inherit" },
  { label: "Cobalto", hex: "#6366f1" },
  { label: "Veridian", hex: "#14b8a6" },
  { label: "Esmeralda", hex: "#10b981" },
  { label: "Âmbar", hex: "#f59e0b" },
  { label: "Carmesim", hex: "#ef4444" },
  { label: "Violeta", hex: "#a855f7" },
];

const BG_COLORS = [
  { label: "Sem fundo", hex: "transparent" },
  { label: "Realce Cobalto", hex: "rgba(99, 102, 241, 0.24)" },
  { label: "Realce Veridian", hex: "rgba(20, 184, 166, 0.24)" },
  { label: "Realce Âmbar", hex: "rgba(245, 158, 11, 0.26)" },
  { label: "Realce Carmesim", hex: "rgba(239, 68, 68, 0.24)" },
  { label: "Realce Violeta", hex: "rgba(168, 85, 247, 0.24)" },
];

export function FloatingSelectionToolbar({
  position,
  blockId,
  multiBlockIds = [],
  mergeableBlockCount = 0,
  pageId,
  selectedText,
  onOpenInlineAi,
  onAfterFormat,
  onMergeSelectedBlocks,
  onDeleteSelectedBlocks,
}: FloatingToolbarProps) {
  const { addCommentThread, showToast } = useWorkspaceStore();
  const [showColorMenu, setShowColorMenu] = useState(false);

  useEffect(() => {
    setShowColorMenu(false);
  }, [selectedText, position?.top, position?.left]);

  if (!position || !selectedText.trim()) return null;

  const isMultiBlock = multiBlockIds.length >= 2;

  const execFormat = (cmd: string, value?: string) => {
    document.execCommand(cmd, false, value);
    onAfterFormat();
  };

  const wrapSelectionWithHtml = (htmlSnippet: string) => {
    document.execCommand("insertHTML", false, htmlSnippet);
    onAfterFormat();
  };

  const handleInlineCode = () => {
    wrapSelectionWithHtml(
      `<code class="px-1.5 py-0.5 rounded bg-sam-subtle font-mono text-[0.9em] text-sam-accent">${escapeHtml(selectedText)}</code>`
    );
  };

  const captureSelectionRange = (): Range | null => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    return sel.getRangeAt(0).cloneRange();
  };

  const restoreSelectionRange = (range: Range | null): boolean => {
    if (!range) return false;
    if (blockId && typeof document !== "undefined") {
      const host = document.querySelector<HTMLElement>(
        `[data-sam-editable="${blockId}"]`
      );
      if (host) {
        if (host.getAttribute("contenteditable") !== "true") {
          host.setAttribute("contenteditable", "true");
        }
        try {
          host.focus({ preventScroll: true });
        } catch {
          host.focus();
        }
      }
    }
    const sel = window.getSelection();
    if (!sel) return false;
    try {
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    } catch {
      return false;
    }
  };

  const handleInlineEquation = async () => {
    const savedRange = captureSelectionRange();
    const latex = await samPrompt({
      title: "Equação matemática inline (LaTeX)",
      defaultValue: selectedText,
      placeholder: "Ex: E = mc^2",
      confirmLabel: "Inserir",
    });
    if (!latex?.trim()) return;
    if (!restoreSelectionRange(savedRange)) return;
    let rendered = escapeHtml(latex);
    try {
      rendered = katex.renderToString(latex, {
        throwOnError: false,
        output: "html",
      });
    } catch {
      rendered = escapeHtml(latex);
    }
    wrapSelectionWithHtml(
      `<span class="sam-inline-math px-1 rounded bg-sam-subtle/70 font-serif" data-math="${escapeHtml(latex)}">${rendered}</span>`
    );
  };

  const handleLink = async () => {
    const savedRange = captureSelectionRange();
    const url = await samPrompt({
      title: "Inserir link na seleção",
      defaultValue: "https://",
      placeholder: "https://exemplo.com",
      inputType: "url",
      confirmLabel: "Aplicar link",
    });
    if (!url?.trim()) return;
    const safeUrl = sanitizeHrefUrl(url);
    if (safeUrl === "#") return;
    if (!restoreSelectionRange(savedRange)) return;
    execFormat("createLink", safeUrl);
  };

  const handleInlineComment = async () => {
    const savedRange = captureSelectionRange();
    const commentText = await samPrompt({
      title: "Adicionar comentário",
      message: `Sobre: "${selectedText.slice(0, 60)}${selectedText.length > 60 ? "…" : ""}"`,
      placeholder: "Escreva seu comentário...",
      confirmLabel: "Comentar",
    });
    if (!commentText?.trim()) return;
    if (!restoreSelectionRange(savedRange)) return;
    const anchorId = `anc_${Date.now()}`;
    const inserted = document.execCommand(
      "insertHTML",
      false,
      `<mark class="bg-amber-400/25 border-b-2 border-amber-400 text-inherit px-0.5 rounded-xs" data-comment-anchor="${anchorId}">${escapeHtml(selectedText)}</mark>`
    );
    onAfterFormat();
    if (!inserted) {
      showToast("Selecione o texto dentro do bloco editável para comentar.");
      return;
    }
    addCommentThread({
      pageId,
      blockId,
      quotedText: selectedText,
      inlineAnchorId: anchorId,
      text: commentText.trim(),
    });
  };

  const maxLeft =
    typeof window !== "undefined" ? Math.max(16, window.innerWidth - 310) : position.left;

  return (
    <div
      style={{
        top: Math.max(12, position.top - 46),
        left: Math.min(maxLeft, Math.max(16, position.left)),
      }}
      onMouseDown={(e) => e.preventDefault()}
      className="fixed z-50 flex items-center gap-0.5 px-1.5 py-1 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float animate-sam-spring-in"
    >
      {/* Botão Assistente IA na Seleção */}
      <button
        type="button"
        onClick={onOpenInlineAi}
        className="flex items-center gap-1 px-2 py-1 rounded-sam-sm bg-sam-ai-soft text-sam-ai text-xs font-medium hover:opacity-90 mr-1"
      >
        <Sparkles className="w-3.5 h-3.5" />
        IA
      </button>

      {isMultiBlock ? (
        <>
          <span className="px-1.5 text-[11px] font-medium text-sam-ink-muted whitespace-nowrap">
            {multiBlockIds.length} blocos
          </span>
          {onMergeSelectedBlocks && mergeableBlockCount >= 2 && (
            <button
              type="button"
              onClick={onMergeSelectedBlocks}
              className="flex items-center gap-1 px-2 py-1 rounded-sam-sm bg-sam-accent text-sam-accent-fg text-xs font-medium hover:opacity-90 whitespace-nowrap"
              title="Mesclar blocos selecionados em um único bloco"
            >
              <Combine className="w-3.5 h-3.5" />
              Mesclar ({mergeableBlockCount})
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              const ok = await copyTextSafely(selectedText);
              showToast(
                ok
                  ? "Texto selecionado copiado!"
                  : "Não foi possível copiar o texto."
              );
            }}
            className="flex items-center gap-1 px-2 py-1 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-secondary hover:text-sam-ink-primary text-xs whitespace-nowrap"
            title="Copiar texto selecionado (Ctrl+C)"
          >
            <Copy className="w-3.5 h-3.5" />
            Copiar
          </button>
          {onDeleteSelectedBlocks && (
            <button
              type="button"
              onClick={onDeleteSelectedBlocks}
              className="p-1.5 rounded-sam-sm hover:bg-sam-danger/15 text-sam-danger transition-colors"
              title="Apagar blocos selecionados"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </>
      ) : (
        <>

      <ToolbarBtn
        icon={<Bold className="w-3.5 h-3.5" />}
        title="Negrito (Ctrl+B)"
        onClick={() => execFormat("bold")}
      />
      <ToolbarBtn
        icon={<Italic className="w-3.5 h-3.5" />}
        title="Itálico (Ctrl+I)"
        onClick={() => execFormat("italic")}
      />
      <ToolbarBtn
        icon={<Underline className="w-3.5 h-3.5" />}
        title="Sublinhado (Ctrl+U)"
        onClick={() => execFormat("underline")}
      />
      <ToolbarBtn
        icon={<Strikethrough className="w-3.5 h-3.5" />}
        title="Tachado"
        onClick={() => execFormat("strikeThrough")}
      />
      <ToolbarBtn
        icon={<Code className="w-3.5 h-3.5" />}
        title="Código inline"
        onClick={handleInlineCode}
      />
      <ToolbarBtn
        icon={<Sigma className="w-3.5 h-3.5" />}
        title="Equação matemática inline (KaTeX)"
        onClick={handleInlineEquation}
      />

      <div className="relative">
        <ToolbarBtn
          icon={<Palette className="w-3.5 h-3.5" />}
          title="Cor do texto e realce de fundo"
          onClick={() => setShowColorMenu((v) => !v)}
        />
        {showColorMenu && (
          <div className="absolute left-0 top-8 w-48 p-2 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float space-y-2 z-50">
            <div className="text-[10px] font-semibold text-sam-ink-muted uppercase">
              Cor do Texto
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {TEXT_COLORS.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => {
                    execFormat("foreColor", c.hex);
                    setShowColorMenu(false);
                  }}
                  style={{ backgroundColor: c.hex === "inherit" ? "#64748b" : c.hex }}
                  className="w-5 h-5 rounded-full border border-white/20"
                  title={c.label}
                />
              ))}
            </div>
            <div className="text-[10px] font-semibold text-sam-ink-muted uppercase flex items-center gap-1 pt-1">
              <Highlighter className="w-3 h-3" />
              Cor de Fundo
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {BG_COLORS.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => {
                    execFormat("hiliteColor", c.hex);
                    setShowColorMenu(false);
                  }}
                  style={{
                    backgroundColor:
                      c.hex === "transparent" ? "transparent" : c.hex,
                  }}
                  className="w-5 h-5 rounded border border-sam-borderStrong"
                  title={c.label}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      <ToolbarBtn
        icon={<Link2 className="w-3.5 h-3.5" />}
        title="Inserir Link"
        onClick={handleLink}
      />
      <ToolbarBtn
        icon={<MessageSquarePlus className="w-3.5 h-3.5 text-amber-500" />}
        title="Comentário inline"
        onClick={handleInlineComment}
      />
        </>
      )}
    </div>
  );
}

function ToolbarBtn({
  icon,
  title,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-secondary hover:text-sam-ink-primary transition-colors"
    >
      {icon}
    </button>
  );
}
