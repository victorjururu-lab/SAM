"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Download,
  Eye,
  FileText,
  GraduationCap,
  History,
  Info,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  MicOff,
  Minimize2,
  Network,
  Paperclip,
  Radio,
  RotateCcw,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  Tag,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  Wand2,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import type {
  SamAiCitationItem,
  SamAiConfidence,
  SamAiToolProposal,
} from "@/types/workspace";
import {
  extractLinkTargets,
  htmlToLiteText,
  type SamAiAttachment,
  type SamAiBlockLite,
  type SamAiPayload,
} from "@/lib/ai/context/workspace-context";
import { runClientPrecisionRetrievalAsync } from "@/lib/ai/rag/client-retrieval";
import { tryClientInstantResponse } from "@/lib/ai/agent/client-instant-actions";
import {
  BROWSER_LLM_TIERS,
  samBrowserLlm,
  useBrowserLlmState,
  type BrowserLlmTier,
} from "@/lib/ai/browser-llm";
import { cn, generateId } from "@/lib/utils/cn";
import { samFetch } from "@/lib/firebase/client";
import { useSamAuth } from "@/components/auth/sam-auth-gate";
import { loadGuestAiPreferences } from "@/lib/storage/guest-storage";
import { AiMarkdown } from "@/components/ai/chat-panel/ai-markdown";
import { SamLogo } from "@/components/brand/sam-logo";
import { useAppearanceStore } from "@/stores/appearance-store";
import {
  AiSettingsDrawer,
  type ClientAiConfigState,
} from "@/components/ai/chat-panel/ai-settings-drawer";

const DEFAULT_CLIENT_CONFIG: ClientAiConfigState = {
  configured: false,
  provider: "auto",
  chatModel: "",
  fastModel: "",
  ollamaBaseUrl: "http://localhost:11434/v1",
  maskedKeys: {
    groq: null,
    nvidia: null,
    google: null,
    mistral: null,
    openrouter: null,
    cloudflare: null,
    cohere: null,
    openai: null,
    anthropic: null,
  },
  preferences: {
    readOnly: false,
    answerLength: "SHORT",
    voiceReply: false,
    blockedVaultIds: [],
  },
  memories: [],
};

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function createSpeechRecognizer(): BrowserSpeechRecognition | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = "pt-BR";
  rec.interimResults = true;
  return rec;
}

function speakTextPt(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const clean = text
    .replace(/[#*_`>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return;
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = "pt-BR";
  u.rate = 1.04;
  window.speechSynthesis.speak(u);
}

export function AiAgentSidePanel({
  embeddedInRightDock = false,
}: {
  embeddedInRightDock?: boolean;
}) {
  const {
    isAiPanelOpen,
    setAiPanelOpen,
    activeVaultId,
    vaultsMeta,
    activePageId,
    pages,
    blocks,
    databases,
    properties,
    cellValues,
    reminders,
    canvases,
    ragChunks,
    aiConversations,
    activeAiConversationId,
    setActiveAiConversationId,
    createAiConversation,
    deleteAiConversation,
    updateAiConversationScope,
    appendAiChatMessage,
    updateAiChatMessage,
    confirmAiToolProposal,
    undoAiToolProposal,
    rejectAiToolProposal,
    setAiMessageFeedback,
    openPageInTab,
  } = useWorkspaceStore();

  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [expandedWidth, setExpandedWidth] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [expandedReasonMsgIds, setExpandedReasonMsgIds] = useState<Record<string, boolean>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [dismissedLocalCard, setDismissedLocalCard] = useState(false);
  const { isGuest, user } = useSamAuth();
  const browserLlm = useBrowserLlmState();
  const [aiConfig, setAiConfig] = useState<ClientAiConfigState>(DEFAULT_CLIENT_CONFIG);
  const [attachments, setAttachments] = useState<SamAiAttachment[]>([]);
  const chatBubbleStyle = useAppearanceStore(
    (s) => s.config.typography.chatBubbleStyle
  );

  // Voz e Gravação de Reunião
  const [voiceMode, setVoiceMode] = useState<"IDLE" | "DICTATE" | "MEETING">("IDLE");
  const [meetingTranscript, setMeetingTranscript] = useState("");
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const cloudAbortRef = useRef<AbortController | null>(null);

  const handleStopGeneration = () => {
    samBrowserLlm.stopGeneration();
    if (cloudAbortRef.current) {
      cloudAbortRef.current.abort();
      cloudAbortRef.current = null;
    }
  };

  const loadConfig = async () => {
    if (isGuest) {
      const guestPrefs = loadGuestAiPreferences();
      setAiConfig({
        ...DEFAULT_CLIENT_CONFIG,
        configured: false,
        serverDefaultActive: false,
        preferences: guestPrefs.preferences,
        memories: guestPrefs.memories,
      });
      return;
    }
    try {
      const res = await samFetch("/api/ai/config", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as ClientAiConfigState;
        setAiConfig(data);
      }
    } catch {
      // mantém padrão
    }
  };

  useEffect(() => {
    loadConfig();
    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [isGuest, user?.uid]);

  const currentVault = vaultsMeta.find((v) => v.id === activeVaultId);
  const activeConv =
    aiConversations.find((c) => c.id === activeAiConversationId) ??
    aiConversations[0];
  const currentPage = pages.find((p) => p.id === activePageId);
  const activeDatabases = databases.filter((d) => !d.isInTrash);

  const scopeType = activeConv?.scopeType ?? "WORKSPACE";
  const effectiveScopePageId = scopeType === "PAGE_SUBTREE" ? activePageId : null;

  // Sugestões inteligentes baseadas na nota aberta agora
  const suggestions = useMemo(() => {
    const base: string[] = [];
    if (currentPage && currentPage.kind !== "FOLDER") {
      base.push(`Resumir "${currentPage.title.slice(0, 26)}"`);
      base.push("Criar cartões de estudo desta nota");
    }
    base.push("Quais tarefas estão pendentes?");
    base.push("Como usar o SAM?");
    base.push("Fazer faxina no cofre");
    return base.slice(0, 4);
  }, [currentPage]);

  if (!isAiPanelOpen) return null;

  const filteredConversations = aiConversations.filter((c) => {
    if (!historySearch.trim()) return true;
    const q = historySearch.toLowerCase();
    return (
      c.title.toLowerCase().includes(q) ||
      c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  });

  const handleAttachFiles = async (files: FileList | null) => {
    if (!files) return;
    const added: SamAiAttachment[] = [];
    for (const file of Array.from(files).slice(0, 3)) {
      if (file.size > 6 * 1024 * 1024) continue;
      if (file.type.startsWith("image/") || file.type === "application/pdf") {
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ""));
          reader.readAsDataURL(file);
        });
        const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
        added.push({ name: file.name, mimeType: file.type, dataBase64: base64 });
      } else {
        const text = await file.text();
        added.push({ name: file.name, mimeType: file.type || "text/plain", text: text.slice(0, 15000) });
      }
    }
    setAttachments((prev) => [...prev, ...added].slice(0, 4));
  };

  const startVoice = (mode: "DICTATE" | "MEETING") => {
    if (voiceMode !== "IDLE") {
      recognitionRef.current?.stop();
      setVoiceMode("IDLE");
      return;
    }
    const rec = createSpeechRecognizer();
    if (!rec) {
      setInput((v) => v || "Seu navegador não suporta ditado por voz — pode digitar normalmente.");
      return;
    }
    rec.continuous = mode === "MEETING";
    recognitionRef.current = rec;
    setVoiceMode(mode);
    if (mode === "MEETING") setMeetingTranscript("");

    rec.onresult = (ev) => {
      let full = "";
      for (let i = 0; i < ev.results.length; i++) {
        full += ev.results[i][0].transcript + " ";
      }
      if (mode === "MEETING") {
        setMeetingTranscript(full.trim());
      } else {
        setInput(full.trim());
      }
    };
    rec.onerror = () => setVoiceMode("IDLE");
    rec.onend = () => {
      setVoiceMode((cur) => (cur === "DICTATE" ? "IDLE" : cur));
    };
    rec.start();
  };

  const finishMeetingAndSummarize = () => {
    recognitionRef.current?.stop();
    const transcript = meetingTranscript.trim();
    setVoiceMode("IDLE");
    setMeetingTranscript("");
    if (!transcript) return;
    sendQuestion("Resuma esta reunião com decisões, tarefas e próximos passos.", {
      mode: "MEETING_SUMMARY",
      extraAttachments: [
        {
          name: "Transcrição da Reunião",
          mimeType: "text/plain",
          text: transcript,
        },
      ],
    });
  };

  const sendQuestion = async (
    questionText: string,
    opts?: {
      mode?: "CHAT" | "MEETING_SUMMARY" | "DAILY_BRIEFING" | "WEEKLY_REVIEW" | "VAULT_CLEANUP";
      extraAttachments?: SamAiAttachment[];
    }
  ) => {
    const trimmed = questionText.trim();
    const allAttachments = [...attachments, ...(opts?.extraAttachments ?? [])];
    if ((!trimmed && allAttachments.length === 0) || !activeConv || loading) return;

    const now = new Date().toISOString();
    const displayText =
      trimmed || `Analisar ${allAttachments.map((a) => a.name).join(", ")}`;

    appendAiChatMessage(activeConv.id, {
      id: generateId("msg"),
      role: "user",
      content: displayText,
      attachments: allAttachments.map((a) => ({ name: a.name, mimeType: a.mimeType })),
      createdAt: now,
    });

    setInput("");
    setAttachments([]);
    setActionsMenuOpen(false);
    setLoading(true);

    try {
      // Compacta blocos (sem enviar HTML pesado nem vetores desnecessários)
      const liteBlocks: SamAiBlockLite[] = blocks.map((b) => ({
        id: b.id,
        pageId: b.pageId,
        parentBlockId: b.parentBlockId,
        type: b.type,
        sortOrder: b.sortOrder,
        text: htmlToLiteText(b.html, b.plainText),
        checked: b.props.checked,
        url: b.props.url,
        fileName: b.props.fileName,
        linkTargets: extractLinkTargets(b.html),
      }));

      // Compacta trechos para o servidor (sem enviar os arrays numéricos de 128 floats)
      const liteChunks = ragChunks.map(({ embedding: _emb, ...rest }) => rest);

      // Histórico recente desta conversa para perguntas de continuação ("e o dela?")
      const history = activeConv.messages.slice(-8).map((m) => ({
        role: m.role,
        content: m.content.slice(0, 700),
      }));

      const fullPayload: SamAiPayload = {
        vaultId: activeVaultId,
        vaultName: currentVault?.name ?? "Cofre Atual",
        nowIso: now,
        scopeType,
        scopePageId: effectiveScopePageId,
        activePageId,
        pages,
        blocks: liteBlocks,
        databases: activeDatabases.map((d) => ({
          id: d.id,
          name: d.name,
          hostPageId: d.hostPageId,
          iconValue: d.iconValue,
        })),
        properties: properties.map((p) => ({
          id: p.id,
          databaseId: p.databaseId,
          name: p.name,
          type: p.type,
          options: p.options,
        })),
        cellValues,
        reminders,
        canvases,
        ragChunks: liteChunks,
        history,
        attachments: allAttachments,
        mode: opts?.mode ?? "CHAT",
      };

      const useCloudLlm =
        !isGuest &&
        aiConfig.configured &&
        (!browserLlm.prefs.preferLocalEngine || !browserLlm.hasWebGpu);
      const hasVisualAttachments = allAttachments.some((a) => Boolean(a.dataBase64));
      const localTier = browserLlm.loadedTier ?? browserLlm.prefs.selectedTier;

      // Em modo Convidado, se enviou imagem/PDF ou cofre está privado, resolve localmente sem chamar servidor
      if (isGuest && isVaultPrivate) {
        appendAiChatMessage(activeConv.id, {
          id: generateId("msg"),
          role: "assistant",
          content:
            "Este cofre está marcado como **privado** nas configurações (⚙️), então o assistente não lê o conteúdo dele.",
          groundedFound: false,
          confidence: "NONE",
          engineLabel: "Cofre Privado",
          createdAt: new Date().toISOString(),
        });
        return;
      }

      if (isGuest && hasVisualAttachments) {
        appendAiChatMessage(activeConv.id, {
          id: generateId("msg"),
          role: "assistant",
          content:
            "Para analisar fotos ou PDFs na nuvem, clique em **Entrar com Google** na barra lateral (suas notas locais podem ser importadas!). No Modo Convidado, o assistente funciona 100% offline no aparelho com texto e anotações.",
          groundedFound: false,
          confidence: "NONE",
          engineLabel: "Modo Convidado",
          createdAt: new Date().toISOString(),
        });
        return;
      }

      // Em modo Offline/Local (sem anexos visuais), executa busca híbrida local + atalho instantâneo 0-GPU
      if (!useCloudLlm && !isVaultPrivate && !hasVisualAttachments) {
        const effectiveQ =
          trimmed || "Analise o conteúdo anexo e resuma os pontos principais.";
        const retrieval = await runClientPrecisionRetrievalAsync({
          question: effectiveQ,
          payload: fullPayload,
          topK: 6,
        });

        // Otimização #4: Atalho instantâneo (0ms GPU) + Ações seguras do Cofre 100% offline!
        const instant = tryClientInstantResponse({
          question: effectiveQ,
          payload: fullPayload,
          retrieval,
          readOnly: aiConfig.preferences.readOnly,
        });
        if (instant) {
          appendAiChatMessage(activeConv.id, {
            id: generateId("msg"),
            role: "assistant",
            content: instant.answer,
            citations: instant.citations,
            toolProposals: instant.toolProposals,
            groundedFound: instant.groundedFound,
            confidence: instant.confidence,
            reasoningSteps: instant.reasoningSteps,
            engineLabel: instant.engineLabel,
            createdAt: new Date().toISOString(),
          });
          if (aiConfig.preferences.voiceReply) {
            speakTextPt(instant.answer);
          }
          return;
        }

        const canUseBrowserLlm =
          browserLlm.hasWebGpu &&
          browserLlm.status !== "downloading" &&
          (browserLlm.status === "ready" ||
            (browserLlm.prefs.hasActivatedBefore &&
              browserLlm.cachedTiers[localTier]));

        if (canUseBrowserLlm) {
          const replyMsgId = generateId("msg");
          const tierLabel = BROWSER_LLM_TIERS[localTier].shortLabel;

          appendAiChatMessage(activeConv.id, {
            id: replyMsgId,
            role: "assistant",
            content: "Pensando...",
            citations: retrieval.citations,
            toolProposals: [],
            groundedFound: retrieval.hits.length > 0,
            confidence: retrieval.confidence,
            reasoningSteps: retrieval.reasoningSteps,
            engineLabel: tierLabel,
            pending: true,
            createdAt: new Date().toISOString(),
          });

          try {
            // Suaviza redesenhos da tela no celular (~12fps) em vez de redesenhar a cada token
            let lastUiFlushAt = 0;
            let pendingPartialText: string | null = null;
            let flushTimer: ReturnType<typeof setTimeout> | null = null;

            const flushUiToken = () => {
              if (pendingPartialText === null) return;
              const textToPaint = pendingPartialText;
              pendingPartialText = null;
              lastUiFlushAt = Date.now();
              updateAiChatMessage(
                activeConv.id,
                replyMsgId,
                { content: textToPaint, pending: true },
                false
              );
            };

            const generated = await samBrowserLlm.generateGroundedReply({
              question:
                allAttachments.length > 0
                  ? `${effectiveQ}\n\n${allAttachments
                      .filter((a) => a.text)
                      .map((a) => `[${a.name}]: ${a.text?.slice(0, 2000)}`)
                      .join("\n")}`
                  : effectiveQ,
              payload: fullPayload,
              retrieval,
              answerLength: aiConfig.preferences.answerLength,
              memories: aiConfig.memories,
              hasAttachments: allAttachments.length > 0,
              onToken: (partial) => {
                pendingPartialText = partial;
                const elapsed = Date.now() - lastUiFlushAt;
                if (elapsed >= 85) {
                  if (flushTimer) {
                    clearTimeout(flushTimer);
                    flushTimer = null;
                  }
                  flushUiToken();
                } else if (!flushTimer) {
                  flushTimer = setTimeout(() => {
                    flushTimer = null;
                    flushUiToken();
                  }, 85 - elapsed);
                }
              },
            });

            if (flushTimer) {
              clearTimeout(flushTimer);
              flushTimer = null;
            }

            const finalText = generated.interrupted
              ? `${generated.text}\n\n_(Geração interrompida)_`
              : generated.text;

            const admitsNotFound =
              /(nao encontrei|nao ha nenhuma anotacao|nao consta nas suas notas|nao esta anotado)/i.test(
                generated.text
                  .toLowerCase()
                  .normalize("NFD")
                  .replace(/[\u0300-\u036f]/g, "")
              );

            const extraSteps = [...retrieval.reasoningSteps];
            if (generated.fromCache) {
              extraSteps.push("Resposta instantânea do cache local (0 ms, sem usar a GPU).");
            }

            updateAiChatMessage(
              activeConv.id,
              replyMsgId,
              {
                content: finalText,
                citations: admitsNotFound ? [] : retrieval.citations,
                groundedFound: !admitsNotFound && retrieval.hits.length > 0,
                confidence: admitsNotFound ? "NONE" : retrieval.confidence,
                reasoningSteps: extraSteps,
                engineLabel: generated.engineLabel,
                pending: false,
              },
              true
            );

            if (aiConfig.preferences.voiceReply && !generated.interrupted) {
              speakTextPt(generated.text);
            }
            return;
          } catch (localErr) {
            const reason =
              localErr instanceof Error ? localErr.message : String(localErr);
            console.error("[SAM BrowserLLM] Falha ao responder:", localErr);

            // Em conta logada, se a IA local falhar por memória/GPU, faz fallback automático para o servidor
            if (!isGuest) {
              try {
                const fallbackRes = await samFetch("/api/ai/chat", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    question: trimmed,
                    ...fullPayload,
                  }),
                });
                if (fallbackRes.ok) {
                  const fb = (await fallbackRes.json()) as {
                    answer?: string;
                    citations?: SamAiCitationItem[];
                    toolProposals?: SamAiToolProposal[];
                    groundedFound?: boolean;
                    confidence?: SamAiConfidence;
                    reasoningSteps?: string[];
                  };
                  const noteHint =
                    localTier === "standard"
                      ? "A IA Local Padrão encontrou um limite do aparelho — experimente a **Versão Leve** nas configurações."
                      : `A IA Local encontrou um erro (${reason.slice(0, 90)}).`;
                  updateAiChatMessage(
                    activeConv.id,
                    replyMsgId,
                    {
                      content: `${fb.answer || "Não consegui responder agora."}\n\n_${noteHint}_`,
                      citations: fb.citations ?? retrieval.citations,
                      toolProposals: fb.toolProposals ?? [],
                      groundedFound: fb.groundedFound ?? false,
                      confidence: fb.confidence ?? retrieval.confidence,
                      reasoningSteps: [
                        ...(fb.reasoningSteps ?? []),
                        `IA Local indisponível (${reason.slice(0, 120)})`,
                      ],
                      engineLabel: "Busca Rápida",
                      pending: false,
                    },
                    true
                  );
                  return;
                }
              } catch {
                // Cai na mensagem de erro real abaixo
              }
            }

            updateAiChatMessage(
              activeConv.id,
              replyMsgId,
              {
                content: `A IA Local encontrou um erro neste aparelho: \`${reason.slice(0, 140)}\`.\n\nTente clicar em **Ativar** novamente nas configurações (**⚙️**) ou testar a **Versão Leve**.`,
                groundedFound: false,
                confidence: "NONE",
                engineLabel: "Erro IA Local",
                pending: false,
              },
              true
            );
            return;
          }
        }

        // Modo Convidado sem modelo WebGPU baixado/suportado: responde localmente sem chamar API do servidor!
        if (isGuest) {
          const topSnippets = retrieval.hits
            .slice(0, 3)
            .map(
              (h) =>
                `- Em **${h.page.title}**: ${h.chunk.content.trim().slice(0, 260)}${h.chunk.content.length > 260 ? "…" : ""}`
            );

          const guestAnswer =
            topSnippets.length > 0
              ? `Encontrei estes trechos nas suas anotações locais:\n\n${topSnippets.join("\n\n")}\n\n_Dica: no **Modo Convidado**, ative a **IA Offline no aparelho** acima (ou em ⚙️) para respostas completas, ou clique em **Entrar com Google** para liberar a nuvem gratuita._`
              : `Não encontrei isso nas suas anotações locais.\n\n_Dica: no **Modo Convidado**, o assistente usa busca rápida e a **IA Offline no aparelho** (ative no cartão acima ou em ⚙️). Se quiser usar a nuvem gratuita do SAM, clique em **Entrar com Google** na barra lateral._`;

          appendAiChatMessage(activeConv.id, {
            id: generateId("msg"),
            role: "assistant",
            content: guestAnswer,
            citations: retrieval.citations,
            toolProposals: [],
            groundedFound: topSnippets.length > 0,
            confidence: retrieval.confidence,
            reasoningSteps: [
              ...retrieval.reasoningSteps,
              "Modo Convidado: busca 100% local neste dispositivo (sem chamadas ao servidor).",
            ],
            engineLabel: "Busca Local · Convidado",
            createdAt: new Date().toISOString(),
          });
          return;
        }
      }

      const abortController = new AbortController();
      cloudAbortRef.current = abortController;
      const res = await samFetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abortController.signal,
        body: JSON.stringify({
          question: trimmed,
          ...fullPayload,
        }),
      });
      cloudAbortRef.current = null;

      const data = (await res.json()) as {
        answer?: string;
        error?: string;
        citations?: SamAiCitationItem[];
        toolProposals?: SamAiToolProposal[];
        groundedFound?: boolean;
        confidence?: SamAiConfidence;
        reasoningSteps?: string[];
        savedMemories?: string[];
        usedProvider?: string;
        modelId?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || `Erro do servidor (${res.status})`);
      }

      const answerText =
        data.answer || "Desculpe, não consegui processar sua pergunta agora.";

      const resolvedEngineLabel =
        data.usedProvider === "groq"
          ? `Groq · ${(data.modelId || "gpt-oss-120b").replace(/^openai\//i, "")}`
          : data.usedProvider === "nvidia"
            ? `NVIDIA · ${(data.modelId || "nemotron-3.5-super").replace(/^[^/]+\//i, "")}`
            : data.usedProvider === "google"
              ? data.modelId || "Gemini 3.5 Flash Lite"
              : data.usedProvider === "mistral"
                ? `Mistral · ${data.modelId || "small"}`
                : data.usedProvider === "openrouter"
                  ? `OpenRouter · ${data.modelId || "free"}`
                  : data.usedProvider === "cloudflare"
                    ? "Cloudflare · Llama 3.3 70B"
                    : data.usedProvider === "cohere"
                      ? `Cohere · ${data.modelId || "command-a"}`
                      : data.usedProvider === "openai"
                        ? data.modelId || "ChatGPT"
                        : data.usedProvider === "anthropic"
                          ? data.modelId || "Claude"
                          : data.usedProvider === "ollama"
                            ? data.modelId || "Ollama Local"
                            : data.usedProvider === "privacy-guard"
                              ? "Cofre Privado"
                              : "Busca Rápida";

      appendAiChatMessage(activeConv.id, {
        id: generateId("msg"),
        role: "assistant",
        content: answerText,
        citations: data.citations ?? [],
        toolProposals: data.toolProposals ?? [],
        groundedFound: data.groundedFound ?? true,
        confidence: data.confidence,
        reasoningSteps: data.reasoningSteps,
        engineLabel: resolvedEngineLabel,
        createdAt: new Date().toISOString(),
      });

      if (data.savedMemories && data.savedMemories.length > 0) {
        loadConfig();
      }
      if (aiConfig.preferences.voiceReply) {
        speakTextPt(answerText);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        appendAiChatMessage(activeConv.id, {
          id: generateId("msg"),
          role: "assistant",
          content: "_(Resposta interrompida.)_",
          groundedFound: false,
          confidence: "NONE",
          createdAt: new Date().toISOString(),
        });
      } else {
        const detail = err instanceof Error ? err.message : "";
        appendAiChatMessage(activeConv.id, {
          id: generateId("msg"),
          role: "assistant",
          content: detail
            ? `Não consegui concluir a resposta agora (${detail.slice(0, 140)}). Pode tentar novamente?`
            : "Tive um probleminha de conexão. Pode tentar perguntar de novo?",
          groundedFound: false,
          confidence: "NONE",
          createdAt: new Date().toISOString(),
        });
      }
    } finally {
      cloudAbortRef.current = null;
      setLoading(false);
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 60);
    }
  };

  const usingCloudEngine =
    !isGuest &&
    aiConfig.configured &&
    (!browserLlm.prefs.preferLocalEngine || !browserLlm.hasWebGpu);

  const providerBadgeLabel = usingCloudEngine
    ? aiConfig.provider === "auto"
      ? "Nuvem Auto"
      : aiConfig.provider === "groq"
        ? "Groq"
        : aiConfig.provider === "nvidia"
          ? "NVIDIA"
          : aiConfig.provider === "google"
            ? "Gemini"
            : aiConfig.provider === "mistral"
              ? "Mistral"
              : aiConfig.provider === "openrouter"
                ? "OpenRouter"
                : aiConfig.provider === "cloudflare"
                  ? "Cloudflare"
                  : aiConfig.provider === "cohere"
                    ? "Cohere"
                    : aiConfig.provider === "openai"
                      ? "ChatGPT"
                      : aiConfig.provider === "anthropic"
                        ? "Claude"
                        : "Ollama"
    : browserLlm.status === "ready" && browserLlm.loadedTier
      ? BROWSER_LLM_TIERS[browserLlm.loadedTier].shortLabel
      : browserLlm.status === "downloading"
        ? `Baixando ${Math.round(browserLlm.progress * 100)}%`
        : "IA Local";

  const isVaultPrivate = aiConfig.preferences.blockedVaultIds.includes(activeVaultId);

  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden bg-sam-surface",
        embeddedInRightDock
          ? "flex-1 min-h-0 w-full"
          : cn(
              "shrink-0 h-dvh border-l border-sam-border transition-all duration-200",
              expandedWidth ? "w-[480px]" : "w-[375px]"
            )
      )}
    >
      {/* Topo Limpo e Acolhedor */}
      <div className="h-11 px-3 border-b border-sam-border flex items-center justify-between bg-sam-canvas/60 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <SamLogo size={24} showWordmark={false} />
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="text-xs font-semibold text-sam-ink-primary truncate">
              Assistente SAM
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              className={cn(
                "text-[10px] px-1.5 py-0.5 rounded-full border transition-colors shrink-0",
                aiConfig.configured
                  ? "bg-sam-ai-soft/50 border-sam-ai/40 text-sam-ai"
                  : "bg-sam-subtle border-sam-border text-sam-ink-muted hover:text-sam-ink-primary"
              )}
              title="Clique para configurar o motor de IA ou preferências"
            >
              {providerBadgeLabel}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setHistoryOpen((v) => !v);
            }}
            className={cn(
              "p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary",
              historyOpen && "bg-sam-subtle text-sam-ai"
            )}
            title="Histórico de conversas"
          >
            <History className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setHistoryOpen(false);
              createAiConversation("WORKSPACE");
            }}
            className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
            title="Nova conversa"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setHistoryOpen(false);
              setSettingsOpen((v) => !v);
            }}
            className={cn(
              "p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary",
              settingsOpen && "bg-sam-subtle text-sam-ai"
            )}
            title="Configurações, privacidade e memórias"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
          {!embeddedInRightDock && (
            <>
              <button
                type="button"
                onClick={() => setExpandedWidth((v) => !v)}
                className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
                title={expandedWidth ? "Reduzir painel" : "Ampliar chat"}
              >
                {expandedWidth ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setAiPanelOpen(false)}
                className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
                title="Fechar assistente"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tela de Configurações (quando aberta) */}
      {settingsOpen ? (
        <AiSettingsDrawer
          config={aiConfig}
          vaults={vaultsMeta}
          onUpdated={(patch) => setAiConfig((cur) => ({ ...cur, ...patch }))}
          onRefresh={loadConfig}
          onClose={() => setSettingsOpen(false)}
        />
      ) : (
        <>
          {/* Barra de Escopo + Ações Rápidas */}
          <div className="px-3 py-2 border-b border-sam-border/70 flex items-center justify-between gap-1.5 text-[11px] bg-sam-surface relative shrink-0">
            <div className="flex items-center gap-0.5 bg-sam-elevated border border-sam-border rounded-full p-0.5">
              <button
                type="button"
                onClick={() =>
                  activeConv &&
                  updateAiConversationScope(activeConv.id, "WORKSPACE")
                }
                className={cn(
                  "px-2 py-0.5 rounded-full transition-colors",
                  scopeType === "WORKSPACE"
                    ? "bg-sam-ai text-white font-medium"
                    : "text-sam-ink-secondary hover:text-sam-ink-primary"
                )}
              >
                Todo o cofre
              </button>
              <button
                type="button"
                onClick={() =>
                  activeConv &&
                  updateAiConversationScope(
                    activeConv.id,
                    "PAGE_SUBTREE",
                    activePageId,
                    null
                  )
                }
                className={cn(
                  "px-2 py-0.5 rounded-full transition-colors truncate max-w-[110px]",
                  scopeType === "PAGE_SUBTREE"
                    ? "bg-sam-ai text-white font-medium"
                    : "text-sam-ink-secondary hover:text-sam-ink-primary"
                )}
              >
                Só esta nota
              </button>
            </div>

            <div className="flex items-center gap-1">
              {aiConfig.preferences.readOnly && (
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center gap-1 text-[10px]"
                  title="Modo Só Ler ativo — clique para alterar"
                >
                  <Eye className="w-3 h-3" />
                  Só ler
                </button>
              )}

              <button
                type="button"
                onClick={() => setActionsMenuOpen((v) => !v)}
                className={cn(
                  "px-2 py-1 rounded-full border text-[11px] flex items-center gap-1 transition-colors",
                  actionsMenuOpen
                    ? "border-sam-ai bg-sam-ai-soft/40 text-sam-ai font-medium"
                    : "border-sam-border bg-sam-elevated text-sam-ink-secondary hover:text-sam-ai hover:border-sam-ai/40"
                )}
              >
                <Wand2 className="w-3 h-3" />
                <span>Ações</span>
              </button>
            </div>

            {/* Menu Flutuante de Ações Inteligentes */}
            {actionsMenuOpen && (
              <div className="absolute right-3 top-10 z-30 w-60 rounded-xl bg-sam-elevated border border-sam-border shadow-lg p-1.5 space-y-0.5 text-xs">
                <QuickActionRow
                  icon={<CalendarCheck className="w-3.5 h-3.5 text-sam-ink-secondary" />}
                  title="Planejar meu dia"
                  subtitle="Tarefas pendentes e lembretes"
                  onClick={() =>
                    sendQuestion("Planeje meu dia com base nas minhas tarefas e prazos", {
                      mode: "DAILY_BRIEFING",
                    })
                  }
                />
                <QuickActionRow
                  icon={<FileText className="w-3.5 h-3.5 text-sam-ink-secondary" />}
                  title="Revisão da semana"
                  subtitle="O que avancei e o que falta"
                  onClick={() =>
                    sendQuestion("Faça minha revisão semanal", {
                      mode: "WEEKLY_REVIEW",
                    })
                  }
                />
                <QuickActionRow
                  icon={<Sparkles className="w-3.5 h-3.5 text-sam-ink-secondary" />}
                  title="Limpar e organizar cofre"
                  subtitle="Achar soltas, vazias e conexões"
                  onClick={() =>
                    sendQuestion("Faça uma faxina no meu cofre", {
                      mode: "VAULT_CLEANUP",
                    })
                  }
                />
                <QuickActionRow
                  icon={<Radio className="w-3.5 h-3.5 text-sam-ink-secondary" />}
                  title="Gravar e resumir reunião"
                  subtitle="Transcreve e extrai decisões"
                  onClick={() => {
                    setActionsMenuOpen(false);
                    startVoice("MEETING");
                  }}
                />
                <QuickActionRow
                  icon={<GraduationCap className="w-3.5 h-3.5 text-sam-ink-secondary" />}
                  title="Cartões de estudo (Quiz)"
                  subtitle="Perguntas da nota aberta"
                  onClick={() =>
                    sendQuestion(
                      `Crie cartões de estudo da nota "${currentPage?.title ?? "atual"}"`
                    )
                  }
                />
                <QuickActionRow
                  icon={<Network className="w-3.5 h-3.5 text-sam-ink-secondary" />}
                  title="Criar Mapa Mental (Canvas)"
                  subtitle="Liga suas notas com setas"
                  onClick={() =>
                    sendQuestion(
                      `Crie um mapa mental sobre ${currentPage?.title ?? currentVault?.name ?? "minhas notas"}`
                    )
                  }
                />
                <QuickActionRow
                  icon={<Tag className="w-3.5 h-3.5 text-sam-ink-secondary" />}
                  title="Sugerir pasta e tags"
                  subtitle="Para a nota aberta agora"
                  onClick={() =>
                    sendQuestion("Sugira pasta e tags para esta nota")
                  }
                />
              </div>
            )}
          </div>

          {/* Painel de Histórico com Busca */}
          {historyOpen && (
            <div className="px-3 py-2 border-b border-sam-border bg-sam-canvas/70 space-y-2 max-h-56 overflow-y-auto shrink-0">
              <div className="flex items-center gap-1.5 bg-sam-elevated border border-sam-border rounded-lg px-2 py-1">
                <Search className="w-3.5 h-3.5 text-sam-ink-muted" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Buscar conversas antigas..."
                  className="flex-1 bg-transparent text-[11px] text-sam-ink-primary focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                {filteredConversations.map((c) => (
                  <div
                    key={c.id}
                    className={cn(
                      "flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg text-[11px] cursor-pointer",
                      c.id === activeConv?.id
                        ? "bg-sam-ai-soft/50 text-sam-ai font-medium"
                        : "hover:bg-sam-subtle text-sam-ink-secondary"
                    )}
                    onClick={() => {
                      setActiveAiConversationId(c.id);
                      setHistoryOpen(false);
                    }}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                      <MessageSquare className="w-3 h-3 shrink-0 opacity-75" />
                      <span className="truncate">{c.title}</span>
                    </span>
                    {aiConversations.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteAiConversation(c.id);
                        }}
                        className="p-0.5 rounded hover:text-red-500 text-sam-ink-muted"
                        title="Apagar conversa"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Aviso de Cofre Privado */}
          {isVaultPrivate && (
            <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-sam-subtle border border-sam-border text-[11px] text-sam-ink-secondary flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0 text-sam-accent" />
                <span>Este cofre está protegido (IA não lê).</span>
              </span>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="underline font-medium shrink-0"
              >
                Alterar
              </button>
            </div>
          )}

          {/* Card Compacto de Ativação da IA Local no Aparelho (Versão Leve / Padrão) */}
          {!usingCloudEngine &&
            browserLlm.status !== "ready" &&
            (browserLlm.status === "downloading" ||
              browserLlm.status === "error" ||
              !dismissedLocalCard) && (
              <div className="mx-3 mt-2 p-2.5 rounded-xl bg-sam-elevated border border-sam-border space-y-2 text-[11px] shrink-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-medium text-sam-ink-primary">
                    <Cpu className="w-3.5 h-3.5 text-sam-accent shrink-0" />
                    <span>
                      {browserLlm.status === "downloading"
                        ? "Preparando IA Local Gratuita"
                        : browserLlm.hasWebGpu
                          ? "Ative a IA Local Gratuita no aparelho"
                          : "Conecte uma chave gratuita do Gemini"}
                    </span>
                  </div>
                  {browserLlm.status !== "downloading" && (
                    <button
                      type="button"
                      onClick={() => setDismissedLocalCard(true)}
                      className="p-0.5 rounded hover:bg-sam-subtle text-sam-ink-muted"
                      title="Ocultar aviso"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {browserLlm.status === "downloading" ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] text-sam-ink-muted">
                      <span className="truncate">{browserLlm.progressText}</span>
                      <span className="font-semibold text-sam-ink-primary shrink-0 ml-2">
                        {Math.round(browserLlm.progress * 100)}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-sam-subtle overflow-hidden">
                      <div
                        className="h-full bg-sam-accent transition-all duration-300"
                        style={{
                          width: `${Math.max(4, Math.round(browserLlm.progress * 100))}%`,
                        }}
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => samBrowserLlm.cancelOrUnload()}
                        className="text-[10px] text-sam-ink-muted hover:text-sam-ink-primary underline"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : !browserLlm.hasWebGpu ? (
                  <div className="space-y-1.5 text-[10px] text-sam-ink-muted">
                    <p>
                      Este navegador não suporta WebGPU para rodar IA local. Cole uma chave gratuita do Gemini para respostas completas sem baixar nada.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="px-2.5 py-1 rounded-lg bg-sam-accent text-sam-accent-fg font-medium text-[11px]"
                    >
                      Configurar chave própria
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-1">
                      {(["light", "standard", "advanced"] as BrowserLlmTier[]).map((t) => {
                        const meta = BROWSER_LLM_TIERS[t];
                        const sel = browserLlm.prefs.selectedTier === t;
                        const cached = browserLlm.cachedTiers[t];
                        const shortName =
                          t === "light"
                            ? "Leve"
                            : t === "standard"
                              ? "Padrão"
                              : "Avançada";
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() =>
                              samBrowserLlm.setPrefs({ selectedTier: t })
                            }
                            className={cn(
                              "text-left px-2 py-1.5 rounded-lg border transition-colors",
                              sel
                                ? "border-sam-accent bg-sam-accent-soft/40 text-sam-ink-primary"
                                : "border-sam-border bg-sam-surface text-sam-ink-secondary hover:border-sam-accent/40"
                            )}
                          >
                            <div className="font-medium text-[10px] flex items-center justify-between gap-0.5">
                              <span className="truncate">{shortName}</span>
                            </div>
                            <div className="text-[9px] text-sam-ink-primary/80 truncate mt-0.5">
                              {meta.modelName}
                            </div>
                            <div className="text-[9px] text-sam-ink-muted truncate">
                              {cached ? "No aparelho" : meta.sizeLabel}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {browserLlm.isMobile &&
                      BROWSER_LLM_TIERS[browserLlm.prefs.selectedTier]
                        .mobileWarning && (
                        <p className="text-[10px] text-sam-ink-muted">
                          {
                            BROWSER_LLM_TIERS[browserLlm.prefs.selectedTier]
                              .mobileWarning
                          }
                        </p>
                      )}

                    {browserLlm.status === "error" && browserLlm.errorMessage && (
                      <div className="p-2 rounded-lg bg-sam-subtle text-[10px] text-sam-ink-secondary space-y-1">
                        <p>{browserLlm.errorMessage}</p>
                        {browserLlm.prefs.selectedTier !== "light" && (
                          <button
                            type="button"
                            onClick={() => samBrowserLlm.loadTier("light")}
                            className="text-sam-accent font-medium underline"
                          >
                            Tentar Versão Leve (Gemma 3 1B)
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          samBrowserLlm.loadTier(browserLlm.prefs.selectedTier)
                        }
                        className="flex-1 py-1.5 px-2.5 rounded-lg bg-sam-accent text-sam-accent-fg font-medium hover:opacity-90 flex items-center justify-center gap-1.5 text-[11px]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>
                          {browserLlm.cachedTiers[browserLlm.prefs.selectedTier]
                            ? "Carregar IA Local"
                            : "Ativar IA Local (1x só)"}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSettingsOpen(true)}
                        className="px-2 py-1.5 rounded-lg bg-sam-subtle text-sam-ink-secondary hover:text-sam-ink-primary text-[10px] shrink-0"
                        title="Conectar sua própria chave do Gemini, ChatGPT ou Claude"
                      >
                        Chave própria
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

          {/* Lista de Mensagens */}
          <div
            style={{ backgroundColor: "var(--sam-chat-panel-bg)" }}
            className="flex-1 overflow-y-auto px-3.5 py-4 space-y-4"
          >
            {activeConv?.messages.map((msg) => {
              const showReason = Boolean(expandedReasonMsgIds[msg.id]);
              const bubbleShapeClass =
                chatBubbleStyle === "CARD"
                  ? "rounded-sam-sm"
                  : chatBubbleStyle === "SOFT"
                    ? "rounded-3xl"
                    : chatBubbleStyle === "MINIMAL"
                      ? "rounded-sam-sm !border-transparent !shadow-none !bg-transparent px-1"
                      : msg.role === "user"
                        ? "rounded-2xl rounded-br-xs"
                        : "rounded-2xl rounded-bl-xs";
              const bubbleInlineStyle: React.CSSProperties =
                chatBubbleStyle === "MINIMAL"
                  ? {
                      color:
                        msg.role === "user"
                          ? "var(--sam-accent)"
                          : "var(--sam-chat-ai-fg)",
                    }
                  : msg.role === "user"
                    ? {
                        backgroundColor: "var(--sam-chat-user-bg)",
                        color: "var(--sam-chat-user-fg)",
                      }
                    : {
                        backgroundColor: "var(--sam-chat-ai-bg)",
                        color: "var(--sam-chat-ai-fg)",
                      };

              return (
                <div
                  key={msg.id}
                  className={cn(
                    "space-y-1.5",
                    msg.role === "user" ? "flex flex-col items-end" : ""
                  )}
                >
                  <div
                    style={bubbleInlineStyle}
                    className={cn(
                      "px-3.5 py-2.5 text-[13px] leading-relaxed max-w-[94%]",
                      bubbleShapeClass,
                      msg.role === "assistant" &&
                        chatBubbleStyle !== "MINIMAL" &&
                        "border border-sam-border shadow-2xs"
                    )}
                  >
                    {msg.role === "user" ? (
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    ) : (
                      <AiMarkdown content={msg.content} />
                    )}

                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {msg.attachments.map((a, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-white/15 border border-white/25"
                          >
                            <Paperclip className="w-2.5 h-2.5 shrink-0" />
                            <span>{a.name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Barra discreta de confiança, "Por que respondi isso?" e ações da mensagem */}
                  {msg.role === "assistant" && (
                    <div className="flex items-center flex-wrap gap-1.5 px-1 text-[10px] text-sam-ink-muted">
                      {msg.confidence && msg.confidence !== "NONE" && (
                        <span
                          className={cn(
                            "px-1.5 py-0.5 rounded-full font-medium",
                            msg.confidence === "HIGH"
                              ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                              : msg.confidence === "MEDIUM"
                                ? "bg-sky-500/12 text-sky-600 dark:text-sky-400"
                                : "bg-amber-500/12 text-amber-600 dark:text-amber-400"
                          )}
                        >
                          {msg.confidence === "HIGH"
                            ? "Baseado nas suas notas"
                            : msg.confidence === "MEDIUM"
                              ? "Pista encontrada"
                              : "Correspondência fraca"}
                        </span>
                      )}
                      {msg.confidence === "NONE" && (
                        <span className="px-1.5 py-0.5 rounded-full bg-sam-subtle text-sam-ink-muted">
                          Não encontrado nas notas
                        </span>
                      )}

                      {msg.engineLabel && (
                        <span className="px-1.5 py-0.5 rounded-full bg-sam-subtle text-sam-ink-muted font-medium">
                          {msg.engineLabel}
                        </span>
                      )}

                      {msg.reasoningSteps && msg.reasoningSteps.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedReasonMsgIds((prev) => ({
                              ...prev,
                              [msg.id]: !prev[msg.id],
                            }))
                          }
                          className="flex items-center gap-0.5 hover:text-sam-ai transition-colors"
                        >
                          <Info className="w-3 h-3" />
                          <span>Por quê?</span>
                          {showReason ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      )}

                      <div className="ml-auto flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setAiMessageFeedback(
                              activeConv.id,
                              msg.id,
                              msg.feedback === "UP" ? null : "UP"
                            )
                          }
                          className={cn(
                            "p-1 rounded hover:bg-sam-subtle",
                            msg.feedback === "UP" && "text-emerald-500"
                          )}
                          title="Resposta útil"
                        >
                          <ThumbsUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setAiMessageFeedback(
                              activeConv.id,
                              msg.id,
                              msg.feedback === "DOWN" ? null : "DOWN"
                            )
                          }
                          className={cn(
                            "p-1 rounded hover:bg-sam-subtle",
                            msg.feedback === "DOWN" && "text-rose-500"
                          )}
                          title="Pode melhorar"
                        >
                          <ThumbsDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (speakingMsgId === msg.id) {
                              window.speechSynthesis?.cancel();
                              setSpeakingMsgId(null);
                            } else {
                              setSpeakingMsgId(msg.id);
                              speakTextPt(msg.content);
                            }
                          }}
                          className={cn(
                            "p-1 rounded hover:bg-sam-subtle",
                            speakingMsgId === msg.id && "text-sam-ai"
                          )}
                          title="Ouvir resposta"
                        >
                          <Volume2 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(msg.content);
                            setCopiedMsgId(msg.id);
                            setTimeout(() => setCopiedMsgId(null), 1500);
                          }}
                          className="p-1 rounded hover:bg-sam-subtle"
                          title="Copiar texto"
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                        {aiConfig.preferences.answerLength === "SHORT" &&
                          msg.groundedFound && (
                            <button
                              type="button"
                              onClick={() =>
                                sendQuestion("Explique isso com mais detalhes.")
                              }
                              className="px-1.5 py-0.5 rounded hover:bg-sam-subtle hover:text-sam-ai"
                            >
                              Explicar mais
                            </button>
                          )}
                      </div>
                    </div>
                  )}

                  {/* Explicação transparente "Por que respondi isso?" */}
                  {showReason && msg.reasoningSteps && (
                    <div className="mx-1 px-2.5 py-2 rounded-xl bg-sam-canvas border border-sam-border/80 text-[11px] text-sam-ink-secondary space-y-1">
                      <div className="font-medium text-sam-ink-primary">
                        Como cheguei nessa resposta:
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {msg.reasoningSteps.map((st, idx) => (
                          <li key={idx}>{st}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Cartões Clicáveis das Fontes (abrem a nota direto no parágrafo) */}
                  {msg.citations && msg.citations.length > 0 && (
                    <div className="w-full space-y-1.5 pl-0.5">
                      {msg.citations.map((cit) => (
                        <button
                          key={`${msg.id}_cit_${cit.citationIndex}`}
                          type="button"
                          onClick={(e) =>
                            openPageInTab(cit.pageId, {
                              highlightBlockId: cit.blockId,
                              inNewTab: e.ctrlKey || e.metaKey,
                            })
                          }
                          className="w-full text-left px-3 py-2 rounded-xl bg-sam-elevated hover:bg-sam-ai-soft/40 border border-sam-border hover:border-sam-ai/50 transition-colors group flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-sam-ai flex items-center gap-1.5 truncate">
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{cit.pageTitle}</span>
                            </div>
                            <p className="text-[11px] text-sam-ink-muted truncate mt-0.5">
                              {cit.quoteSnippet}
                            </p>
                          </div>
                          <ArrowUpRight className="w-4 h-4 text-sam-ink-muted group-hover:text-sam-ai shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Prévia Segura de Ações (Aplicar / Cancelar / Desfazer com 1 clique!) */}
                  {msg.toolProposals &&
                    msg.toolProposals.map((tp) => (
                      <div
                        key={tp.id}
                        className="w-full p-3 rounded-xl bg-sam-elevated border border-sam-accent/40 space-y-2 text-xs shadow-2xs"
                      >
                        <p className="font-semibold text-sam-ink-primary flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-sam-accent shrink-0" />
                          <span>{tp.previewSummary}</span>
                        </p>

                        {tp.previewLines && tp.previewLines.length > 0 && (
                          <div className="px-2.5 py-1.5 rounded-lg bg-sam-canvas border border-sam-border/70 text-[11px] text-sam-ink-secondary space-y-0.5 max-h-28 overflow-y-auto">
                            {tp.previewLines.map((line, i) => (
                              <div key={i} className="truncate">
                                {line}
                              </div>
                            ))}
                          </div>
                        )}

                        {tp.status === "AWAITING_CONFIRMATION" ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                confirmAiToolProposal(activeConv.id, msg.id, tp.id)
                              }
                              className="flex-1 py-1.5 px-3 rounded-lg bg-sam-accent text-white font-medium hover:bg-sam-accent-hover flex items-center justify-center gap-1.5"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Aplicar
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                rejectAiToolProposal(activeConv.id, msg.id, tp.id)
                              }
                              className="py-1.5 px-3 rounded-lg bg-sam-subtle text-sam-ink-secondary hover:text-sam-ink-primary"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : tp.status === "EXECUTED" ? (
                          <div className="flex items-center justify-between gap-2 text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                            <span className="truncate">
                              ✓ {tp.resultSummary || "Aplicado!"}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                undoAiToolProposal(activeConv.id, msg.id, tp.id)
                              }
                              className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded bg-white/70 dark:bg-black/25 hover:opacity-80 text-sam-ink-primary"
                              title="Desfazer esta ação"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Desfazer
                            </button>
                          </div>
                        ) : (
                          <div className="text-[11px] px-2.5 py-1 rounded-lg bg-sam-subtle text-sam-ink-muted">
                            {tp.resultSummary ||
                              (tp.status === "UNDONE" ? "Ação desfeita." : "Cancelado.")}
                          </div>
                        )}
                      </div>
                    ))}
                </div>
              );
            })}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-sam-ai px-2 py-1">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Analisando suas anotações com cuidado...</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Banner de Gravação de Reunião Ao Vivo */}
          {voiceMode === "MEETING" && (
            <div className="mx-3 mb-2 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/35 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-rose-600 dark:text-rose-400">
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                  Ouvindo reunião ao vivo...
                </span>
                <button
                  type="button"
                  onClick={finishMeetingAndSummarize}
                  className="px-2.5 py-1 rounded-lg bg-rose-500 text-white text-[11px] font-medium flex items-center gap-1 hover:opacity-90"
                >
                  <Square className="w-3 h-3" />
                  Finalizar e Resumir
                </button>
              </div>
              <div className="text-[11px] text-sam-ink-secondary max-h-20 overflow-y-auto">
                {meetingTranscript || "Pode falar normalmente — vou transcrevendo aqui..."}
              </div>
            </div>
          )}

          {/* Área de Entrada: Sugestões + Anexos + Voz + Mensagem */}
          <div className="p-3 pb-safe border-t border-sam-border bg-sam-canvas space-y-2 shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {suggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => sendQuestion(sug)}
                  className="shrink-0 px-2.5 py-1 rounded-full bg-sam-surface hover:bg-sam-subtle border border-sam-border text-[11px] text-sam-ink-secondary transition-colors"
                >
                  {sug}
                </button>
              ))}
            </div>

            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {attachments.map((att, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sam-ai-soft/50 border border-sam-ai/30 text-[11px] text-sam-ai"
                  >
                    <Paperclip className="w-3 h-3 shrink-0" />
                    <span>{att.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf,.txt,.md,.csv"
              multiple
              className="hidden"
              onChange={(e) => {
                handleAttachFiles(e.target.files);
                e.target.value = "";
              }}
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendQuestion(input);
              }}
              style={{ backgroundColor: "var(--sam-chat-input-bg)" }}
              className="flex items-center gap-1.5 border border-sam-border focus-within:border-sam-ai rounded-sam-xl px-2.5 py-1.5 shadow-2xs"
            >
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-1.5 rounded-full text-sam-ink-muted hover:text-sam-ai hover:bg-sam-subtle shrink-0"
                title="Enviar foto (recibo, lousa, página), PDF ou arquivo de texto"
              >
                <Paperclip className="w-3.5 h-3.5" />
              </button>

              <input
                type="text"
                data-sam-native-undo="true"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  scopeType === "PAGE_SUBTREE"
                    ? `Pergunte sobre "${currentPage?.title ?? "esta nota"}"...`
                    : "Pergunte, peça para anotar, lembrar ou organizar..."
                }
                className="flex-1 bg-transparent py-1 text-xs text-sam-ink-primary placeholder:text-sam-ink-muted focus:outline-none min-w-0"
              />

              <button
                type="button"
                onClick={() => startVoice("DICTATE")}
                className={cn(
                  "p-1.5 rounded-full shrink-0 transition-colors",
                  voiceMode === "DICTATE"
                    ? "bg-rose-500 text-white animate-pulse"
                    : "text-sam-ink-muted hover:text-sam-ai hover:bg-sam-subtle"
                )}
                title={voiceMode === "DICTATE" ? "Parar ditado" : "Falar por voz"}
              >
                {voiceMode === "DICTATE" ? (
                  <MicOff className="w-3.5 h-3.5" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
              </button>

              {loading ? (
                <button
                  type="button"
                  onClick={handleStopGeneration}
                  className="p-2 rounded-full bg-rose-600 text-white hover:bg-rose-700 transition-colors shrink-0"
                  title="Parar geração"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() && attachments.length === 0}
                  className="p-2 rounded-full bg-sam-ai text-white hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0"
                  title="Enviar mensagem"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              )}
            </form>
          </div>
        </>
      )}
    </div>
  );
}

function QuickActionRow({
  icon,
  title,
  subtitle,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sam-subtle flex items-center gap-2 transition-colors"
    >
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block font-medium text-sam-ink-primary truncate">
          {title}
        </span>
        <span className="block text-[10px] text-sam-ink-muted truncate">
          {subtitle}
        </span>
      </span>
    </button>
  );
}
