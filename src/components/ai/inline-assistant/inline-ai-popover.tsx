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
import { useSamAuth } from "@/components/auth/sam-auth-gate";
import { samBrowserLlm, useBrowserLlmState } from "@/lib/ai/browser-llm";
import { splitSentences } from "@/lib/ai/rag/text-analysis";
import { loadGuestAiPreferences } from "@/lib/storage/guest-storage";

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
  const { activeVaultId, pages, blocks, ragChunks } = useWorkspaceStore();
  const { isGuest } = useSamAuth();
  const browserLlm = useBrowserLlmState();
  const [customPrompt, setCustomPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [usedEngine, setUsedEngine] = useState<"local" | "cloud" | null>(null);
  const [isTodoOutput, setIsTodoOutput] = useState(false);

  const page = pages.find((p) => p.id === pageId);
  const fullPageText = blocks
    .filter((b) => b.pageId === pageId)
    .map((b) => b.plainText)
    .filter(Boolean)
    .join("\n");

  const contextText = selectedText?.trim() ? selectedText : fullPageText;

  const buildLocalInlinePrompt = (
    action: string,
    opts?: { tone?: string; targetLanguage?: string },
    ragContext?: string
  ): { system: string; user: string } => {
    const snippet = contextText.slice(0, browserLlm.isMobile ? 1600 : 3200);
    const system =
      "Você é o assistente de escrita do SAM. Responda em português do Brasil, de forma limpa e direta, devolvendo apenas o texto pronto para colar na nota (sem introduções como 'Aqui está').";

    switch (action) {
      case "SUMMARIZE_PAGE":
        return {
          system,
          user: `Resuma o texto abaixo em tópicos claros e objetivos:\n\n${snippet}`,
        };
      case "EXTRACT_TODOS":
        return {
          system,
          user: `Extraia uma lista enxuta de tarefas práticas (1 tarefa por linha, começando com "- ") a partir do texto:\n\n${snippet}`,
        };
      case "FIX_GRAMMAR":
        return {
          system,
          user: `Corrija erros de ortografia, pontuação e clareza mantendo o sentido original:\n\n${snippet}`,
        };
      case "REWRITE_TONE":
        return {
          system,
          user: `Reescreva o texto com tom ${opts?.tone || "mais claro e profissional"}:\n\n${snippet}`,
        };
      case "TRANSLATE":
        return {
          system,
          user: `Traduza o texto abaixo para ${opts?.targetLanguage || "inglês"} preservando o sentido:\n\n${snippet}`,
        };
      case "CONTINUE_WRITING":
        return {
          system,
          user: `Continue escrevendo de forma natural e coerente a partir do final deste texto:\n\n${snippet}`,
        };
      case "EXPLAIN_SIMPLE":
        return {
          system,
          user: `Explique o conteúdo abaixo em linguagem bem simples e fácil de entender:\n\n${snippet}`,
        };
      case "FLASHCARDS":
        return {
          system,
          user: `Crie de 4 a 6 cartões de estudo (formato "P: ... / R: ...") com base neste conteúdo:\n\n${snippet}`,
        };
      case "ORGANIZE_NOTES":
        return {
          system,
          user: `Organize o texto abaixo com subtítulos claros e tópicos limpos:\n\n${snippet}`,
        };
      default:
        return {
          system,
          user: `${customPrompt.trim() || "Melhore este texto."}${
            ragContext ? `\n\nNotas relacionadas:\n${ragContext.slice(0, 1200)}` : ""
          }\n\nTexto da nota (${page?.title || "Nota"}):\n${snippet}`,
        };
    }
  };

  const buildDeterministicInlineFallback = (action: string): string => {
    const sents = splitSentences(contextText).filter((s) => s.trim().length > 10);
    if (sents.length === 0) {
      return "Escreva um pouco mais na nota para gerar sugestões offline.";
    }
    if (action === "EXTRACT_TODOS") {
      return sents
        .slice(0, 6)
        .map((s) => `- ${s.replace(/^[-•*]\s*/, "")}`)
        .join("\n");
    }
    if (action === "FLASHCARDS") {
      return sents
        .slice(0, 5)
        .map((s, i) => `**Cartão ${i + 1}**\n- P: Qual é o ponto-chave sobre "${page?.title || "este tema"}"?\n- R: ${s}`)
        .join("\n\n");
    }
    return `**Resumo rápido (${page?.title || "Nota"}):**\n${sents
      .slice(0, 5)
      .map((s) => `- ${s}`)
      .join("\n")}`;
  };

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
    setPreview(null);
    setIsTodoOutput(action === "EXTRACT_TODOS");

    // Respeita bloqueio de privacidade do cofre tanto em Modo Convidado quanto em contas logadas
    let privacyVerified = false;
    if (isGuest) {
      const guestPrefs = loadGuestAiPreferences();
      if (guestPrefs.preferences.blockedVaultIds.includes(activeVaultId)) {
        setPreview(
          "🔒 Este cofre está marcado como Privado nas configurações da IA. Desmarque a proteção para usar o Assistente de Escrita aqui."
        );
        setLoading(false);
        return;
      }
      privacyVerified = true;
    } else if (typeof navigator !== "undefined" && !navigator.onLine) {
      privacyVerified = true;
    } else {
      try {
        const cfgRes = await samFetch("/api/ai/config", { cache: "no-store" });
        if (cfgRes.ok) {
          const cfgData = (await cfgRes.json()) as {
            preferences?: { blockedVaultIds?: string[] };
          };
          if (cfgData.preferences?.blockedVaultIds?.includes(activeVaultId)) {
            setPreview(
              "🔒 Este cofre está marcado como Privado nas configurações da IA. Desmarque a proteção para usar o Assistente de Escrita aqui."
            );
            setLoading(false);
            return;
          }
          privacyVerified = true;
        }
      } catch {
        // Mantém privacyVerified = false (não roda IA local sem confirmar blockedVaultIds; servidor também valida)
      }
    }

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

    const preferLocal =
      privacyVerified &&
      (isGuest ||
        (typeof navigator !== "undefined" && !navigator.onLine) ||
        (browserLlm.prefs.preferLocalEngine && samBrowserLlm.canRunLocallyNow()));

    if (preferLocal) {
      setUsedEngine("local");
      if (samBrowserLlm.canRunLocallyNow()) {
        try {
          const prompt = buildLocalInlinePrompt(action, opts, ragContext);
          const result = await samBrowserLlm.generateDirectText({
            systemPrompt: prompt.system,
            userPrompt: prompt.user,
            temperature: action === "FIX_GRAMMAR" || action === "EXTRACT_TODOS" ? 0.12 : 0.28,
            onToken: (partial) => setPreview(partial),
          });
          setPreview(result || buildDeterministicInlineFallback(action));
          setLoading(false);
          return;
        } catch {
          // Fallback local extrativo caso GPU falhe
        }
      }
      if (isGuest || (typeof navigator !== "undefined" && !navigator.onLine)) {
        setPreview(buildDeterministicInlineFallback(action));
        setLoading(false);
        return;
      }
    }

    try {
      setUsedEngine("cloud");
      const res = await samFetch("/api/ai/inline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vaultId: activeVaultId,
          action,
          text: contextText,
          pageTitle: page?.title,
          tone: opts?.tone,
          targetLanguage: opts?.targetLanguage,
          customPrompt,
          ragContext,
        }),
      });
      if (res.status === 403) {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
          privacyBlocked?: boolean;
        };
        if (errData.privacyBlocked) {
          setPreview(
            errData.error ||
              "🔒 Este cofre está marcado como Privado nas configurações da IA."
          );
          return;
        }
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { output?: string; warning?: string };
      const bodyText = data.output ?? "Sem resposta gerada.";
      setPreview(data.warning ? `⚠️ ${data.warning}\n\n${bodyText}` : bodyText);
    } catch {
      // Se a nuvem falhar e a privacidade do cofre já tiver sido verificada, tenta IA Local
      if (privacyVerified && samBrowserLlm.canRunLocallyNow()) {
        try {
          setUsedEngine("local");
          const prompt = buildLocalInlinePrompt(action, opts, ragContext);
          const result = await samBrowserLlm.generateDirectText({
            systemPrompt: prompt.system,
            userPrompt: prompt.user,
            onToken: (partial) => setPreview(partial),
          });
          setPreview(result || buildDeterministicInlineFallback(action));
          return;
        } catch {
          // cai no fallback determinístico abaixo
        }
      }
      setPreview(
        privacyVerified
          ? buildDeterministicInlineFallback(action)
          : "Não foi possível verificar as configurações de privacidade deste cofre agora. Tente novamente em instantes."
      );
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
          {usedEngine && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sam-subtle text-sam-ink-muted font-normal">
              {usedEngine === "local" ? "IA Local" : "Nuvem"}
            </span>
          )}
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
