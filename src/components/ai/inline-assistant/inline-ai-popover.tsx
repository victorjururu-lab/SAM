"use client";

import React, { useState } from "react";
import {
  BookOpen,
  CheckSquare,
  FileText,
  GraduationCap,
  Languages,
  ListTree,
  Loader2,
  PenLine,
  Sparkles,
  SpellCheck,
  Wand2,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { retrieveRelevant } from "@/lib/ai/rag/retrieval";
import { samFetch } from "@/lib/firebase/client";

interface InlineAiPopoverProps {
  pageId: string;
  blockId: string;
  selectedText?: string;
  onInsertResult: (text: string, asTaskItems?: boolean) => void;
  onClose: () => void;
}

export function InlineAiPopover({
  pageId,
  selectedText,
  onInsertResult,
  onClose,
}: InlineAiPopoverProps) {
  const { pages, blocks, ragChunks } = useWorkspaceStore();
  const [customPrompt, setCustomPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [isTodoOutput, setIsTodoOutput] = useState(false);

  const page = pages.find((p) => p.id === pageId);
  const fullPageText = blocks
    .filter((b) => b.pageId === pageId)
    .map((b) => b.plainText)
    .filter(Boolean)
    .join("\n");

  const contextText = selectedText?.trim() ? selectedText : fullPageText;

  const runAction = async (
    action:
      | "SUMMARIZE_PAGE"
      | "EXTRACT_TODOS"
      | "REWRITE_TONE"
      | "FIX_GRAMMAR"
      | "TRANSLATE"
      | "CONTINUE_WRITING"
      | "DRAFT_WITH_RAG_CONTEXT"
      | "EXPLAIN_SIMPLE"
      | "FLASHCARDS"
      | "ORGANIZE_NOTES",
    opts?: { tone?: string; targetLanguage?: string }
  ) => {
    setLoading(true);
    setIsTodoOutput(action === "EXTRACT_TODOS");

    let ragContext = "";
    if (action === "DRAFT_WITH_RAG_CONTEXT" && customPrompt.trim()) {
      const res = retrieveRelevant({
        query: customPrompt,
        chunks: ragChunks,
        pages,
        scopeType: "WORKSPACE",
        topK: 4,
      });
      ragContext = res.hits
        .map((h) => `[Nota "${h.page.title}"]: ${h.contextText}`)
        .join("\n");
    }

    try {
      const res = await samFetch("/api/ai/inline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          text: contextText,
          pageTitle: page?.title,
          tone: opts?.tone,
          targetLanguage: opts?.targetLanguage,
          customPrompt,
          ragContext,
        }),
      });
      const data = (await res.json()) as { output?: string };
      setPreview(data.output ?? "Sem resposta gerada.");
    } catch {
      setPreview("Não foi possível concluir a geração agora.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="my-2 w-full max-w-xl rounded-sam-lg bg-sam-elevated border border-sam-ai/40 shadow-sam-ai-halo p-3 space-y-2.5 z-40 animate-sam-spring-in text-xs">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 font-semibold text-sam-ai">
          <Sparkles className="w-3.5 h-3.5" />
          Assistente de Escrita SAM{" "}
          <span className="font-normal text-sam-ink-muted">
            {selectedText ? "(texto selecionado)" : "(usando esta nota)"}
          </span>
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Prompt livre conectado às notas do cofre */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (customPrompt.trim()) runAction("DRAFT_WITH_RAG_CONTEXT");
        }}
        className="flex items-center gap-1.5"
      >
        <input
          type="text"
          autoFocus
          value={customPrompt}
          onChange={(e) => setCustomPrompt(e.target.value)}
          placeholder="Peça para escrever algo usando suas notas (ex: rascunho de e-mail, roteiro)..."
          className="flex-1 rounded-sam-sm bg-sam-surface border border-sam-border px-2.5 py-1.5 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-ai"
        />
        <button
          type="submit"
          disabled={loading || !customPrompt.trim()}
          className="px-3 py-1.5 rounded-sam-sm bg-sam-ai text-white font-medium hover:opacity-90 disabled:opacity-50"
        >
          Escrever
        </button>
      </form>

      {/* Ações Rápidas Amigáveis */}
      <div className="flex flex-wrap gap-1.5">
        <QuickAiChip
          icon={<FileText className="w-3 h-3" />}
          label="Resumir nota"
          onClick={() => runAction("SUMMARIZE_PAGE")}
        />
        <QuickAiChip
          icon={<CheckSquare className="w-3 h-3" />}
          label="Extrair tarefas"
          onClick={() => runAction("EXTRACT_TODOS")}
        />
        <QuickAiChip
          icon={<ListTree className="w-3 h-3" />}
          label="Organizar bagunça"
          onClick={() => runAction("ORGANIZE_NOTES")}
        />
        <QuickAiChip
          icon={<BookOpen className="w-3 h-3" />}
          label="Explicar simples"
          onClick={() => runAction("EXPLAIN_SIMPLE")}
        />
        <QuickAiChip
          icon={<GraduationCap className="w-3 h-3" />}
          label="Cartões de estudo"
          onClick={() => runAction("FLASHCARDS")}
        />
        <QuickAiChip
          icon={<SpellCheck className="w-3 h-3" />}
          label="Corrigir texto"
          onClick={() => runAction("FIX_GRAMMAR")}
        />
        <QuickAiChip
          icon={<PenLine className="w-3 h-3" />}
          label="Continuar no meu estilo"
          onClick={() => runAction("CONTINUE_WRITING")}
        />
        <QuickAiChip
          icon={<Wand2 className="w-3 h-3" />}
          label="Deixar mais curto"
          onClick={() => runAction("REWRITE_TONE", { tone: "Conciso e direto" })}
        />
        <QuickAiChip
          icon={<Languages className="w-3 h-3" />}
          label="Traduzir p/ Inglês"
          onClick={() => runAction("TRANSLATE", { targetLanguage: "Inglês" })}
        />
        <QuickAiChip
          icon={<Languages className="w-3 h-3" />}
          label="Traduzir p/ Espanhol"
          onClick={() => runAction("TRANSLATE", { targetLanguage: "Espanhol" })}
        />
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-sam-ai py-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Lendo suas notas e preparando o texto...</span>
        </div>
      )}

      {preview && !loading && (
        <div className="p-2.5 rounded-sam-md bg-sam-surface border border-sam-border space-y-2">
          <pre className="whitespace-pre-wrap font-sans text-xs text-sam-ink-primary leading-relaxed max-h-48 overflow-y-auto">
            {preview}
          </pre>
          <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-sam-border">
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="px-2.5 py-1 rounded bg-sam-subtle text-sam-ink-secondary hover:text-sam-ink-primary"
            >
              Descartar
            </button>
            <button
              type="button"
              onClick={() => {
                onInsertResult(preview, isTodoOutput);
                onClose();
              }}
              className="px-3 py-1 rounded bg-sam-ai text-white font-medium hover:opacity-90"
            >
              Inserir na Nota
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function QuickAiChip({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 px-2 py-1 rounded-sam-sm bg-sam-surface border border-sam-border hover:border-sam-ai text-[11px] text-sam-ink-secondary hover:text-sam-ai transition-colors"
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
