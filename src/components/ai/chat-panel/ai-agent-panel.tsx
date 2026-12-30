"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cloud,
  Copy,
  CornerDownLeft,
  Cpu,
  Download,
  Eye,
  FilePlus2,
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
  PanelRightClose,
  Paperclip,
  Plus,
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
import {
  buildSmartExtractiveAnswer,
  runClientPrecisionRetrievalAsync,
} from "@/lib/ai/rag/client-retrieval";
import {
  indexExtractedPdfPagesForAi,
  indexPdfFileForAi,
  selectRelevantPdfChunksForQuestion,
} from "@/lib/ai/rag/pdf-rag-indexer";
import {
  extractTextFromImageOffline,
  extractTextFromScannedPdfOffline,
} from "@/lib/ai/ocr/local-ocr";
import {
  buildHybridLocalProposal,
  tryClientInstantResponse,
} from "@/lib/ai/agent/client-instant-actions";
import {
  BROWSER_LLM_TIERS,
  samBrowserLlm,
  useBrowserLlmState,
  type BrowserLlmTier,
} from "@/lib/ai/browser-llm";
import { cn, generateId, simpleHash } from "@/lib/utils/cn";
import { samFetch } from "@/lib/firebase/client";
import { useSamAuth } from "@/components/auth/sam-auth-gate";
import {
  loadGuestAiPreferences,
  saveGuestAiPreferences,
} from "@/lib/storage/guest-storage";
import { AiMarkdown } from "@/components/ai/chat-panel/ai-markdown";
import { SamLogo } from "@/components/brand/sam-logo";
import { useAppearanceStore } from "@/stores/appearance-store";
import {
  AiSettingsDrawer,
  type ClientAiConfigState,
} from "@/components/ai/chat-panel/ai-settings-drawer";
import { compareSortOrder } from "@/lib/utils/fractional";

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

function speakTextPt(text: string, onEnd?: () => void) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onEnd?.();
    return;
  }
  window.speechSynthesis.cancel();
  const clean = text
    .replace(/[#*_`>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) {
    onEnd?.();
    return;
  }
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = "pt-BR";
  u.rate = 1.04;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  window.speechSynthesis.speak(u);
}

async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback abaixo
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function formatEngineLabel(usedProvider?: string, modelId?: string): string {
  switch (usedProvider) {
    case "groq":
      return `Groq · ${(modelId || "gpt-oss-120b").replace(/^openai\//i, "")}`;
    case "nvidia":
      return `NVIDIA · ${(modelId || "nemotron-3.5-super").replace(/^[^/]+\//i, "")}`;
    case "google":
      return modelId || "Gemini 3.5 Flash Lite";
    case "openrouter":
      return `OpenRouter · ${modelId || "free"}`;
    case "cloudflare":
      return `Cloudflare · ${(modelId || "Llama 3.3 70B").replace(/^@cf\/[^/]+\//i, "")}`;
    case "cohere":
      return `Cohere · ${modelId || "command-a"}`;
    case "openai":
      return modelId || "ChatGPT";
    case "anthropic":
      return modelId || "Claude";
    case "ollama":
      return modelId || "Ollama Local";
    case "privacy-guard":
      return "Cofre Privado";
    default:
      return "Busca Rápida";
  }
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
    glossaries,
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
    createPage,
    addBlock,
    showToast,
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

  // Pré-aquecimento silencioso da GPU quando o usuário abre o chat e vai usar IA Local (já em cache)
  const panelVisible = embeddedInRightDock || isAiPanelOpen;
  const localEngineExpected =
    browserLlm.hasWebGpu &&
    (isGuest || !aiConfig.configured || browserLlm.prefs.preferLocalEngine);

  useEffect(() => {
    if (!panelVisible || !localEngineExpected) return;
    const timer = window.setTimeout(() => {
      samBrowserLlm.warmupIfCached();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    panelVisible,
    localEngineExpected,
    browserLlm.status,
    browserLlm.prefs.selectedTier,
    browserLlm.cachedTiers,
  ]);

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

  const filteredConversations = [...aiConversations]
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .filter((c) => {
      if (!historySearch.trim()) return true;
      const q = historySearch.toLowerCase();
      return (
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
      );
    });

  const formatChatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      const now = new Date();
      const sameDay =
        d.getDate() === now.getDate() &&
        d.getMonth() === now.getMonth() &&
        d.getFullYear() === now.getFullYear();
      if (sameDay) {
        return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      }
      return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
    } catch {
      return "";
    }
  };

  const hasUserMessages = Boolean(
    activeConv?.messages.some((m) => m.role === "user")
  );

  const handleAttachFiles = async (files: FileList | null) => {
    if (!files) return;
    const added: SamAiAttachment[] = [];
    // Só pula o OCR offline quando o provedor ativo realmente suporta visão (Gemini/OpenAI/Claude);
    // em provedores somente-texto (Groq, NVIDIA, Cloudflare, OpenRouter, Cohere) extrai texto no aparelho!
    const hasMultimodalCloudProvider =
      aiConfig.configured &&
      (aiConfig.provider === "auto"
        ? Boolean(
            aiConfig.maskedKeys.google ||
              aiConfig.maskedKeys.openai ||
              aiConfig.maskedKeys.anthropic
          )
        : aiConfig.provider === "google" ||
          aiConfig.provider === "openai" ||
          aiConfig.provider === "anthropic");
    const preferOfflineOcr =
      isGuest ||
      !aiConfig.configured ||
      !hasMultimodalCloudProvider ||
      browserLlm.prefs.preferLocalEngine ||
      (typeof navigator !== "undefined" && !navigator.onLine);

    for (const file of Array.from(files).slice(0, 3)) {
      const isPdf =
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf");

      if (isPdf) {
        try {
          let lastToastAt = 0;
          const pdfBlockId = `chat_pdf_${simpleHash(`${file.name}:${file.size}`)}`;
          showToast(`Indexando PDF "${file.name}" para a IA...`);
          const indexed = await indexPdfFileForAi({
            file,
            workspaceId: activeVaultId,
            pageId: "__chat_attachment__",
            blockId: pdfBlockId,
            ancestryPath: "/",
            fileName: file.name,
            onProgress: (cur, total) => {
              const nowMs = Date.now();
              if (nowMs - lastToastAt > 1200 || cur === total) {
                lastToastAt = nowMs;
                showToast(`Lendo "${file.name}" (pág. ${cur}/${total})...`);
              }
            },
          });

          if (indexed.pagesWithText > 0) {
            showToast(
              `"${file.name}" pronto para a IA (${indexed.pagesWithText}/${indexed.totalPages} págs. indexadas)!`
            );
            added.push({
              name: file.name,
              mimeType: "application/pdf",
              text: `[PDF "${file.name}" indexado com ${indexed.totalPages} páginas (${indexed.pagesWithText} com texto). Os trechos exatos mais relevantes são carregados automaticamente a cada pergunta.]`,
            });
          } else if (preferOfflineOcr || file.size > 6 * 1024 * 1024) {
            // PDF escaneado como imagem: roda OCR offline no navegador (Tesseract.js PT+EN)!
            showToast(`"${file.name}" é escaneado — iniciando OCR offline no aparelho...`);
            const ocrRes = await extractTextFromScannedPdfOffline(file, {
              maxPages: 10,
              onProgress: (cur, lim) =>
                showToast(`OCR offline em "${file.name}" (pág. ${cur}/${lim})...`),
            });
            if (ocrRes.pages.length > 0) {
              await indexExtractedPdfPagesForAi({
                workspaceId: activeVaultId,
                pageId: "__chat_attachment__",
                blockId: pdfBlockId,
                ancestryPath: "/",
                fileName: file.name,
                totalPages: ocrRes.totalPages,
                pages: ocrRes.pages,
              });
              showToast(
                `OCR concluído em "${file.name}" (${ocrRes.pages.length} págs. lidas offline)!`
              );
              added.push({
                name: file.name,
                mimeType: "application/pdf",
                text: `[PDF escaneado "${file.name}" lido via OCR offline (${ocrRes.pages.length}/${ocrRes.totalPages} páginas indexadas).]`,
              });
            } else {
              showToast(`Não encontrei texto legível em "${file.name}".`);
            }
          } else {
            // Logado na nuvem com PDF escaneado <= 6 MB: envia base64 para IA multimodal
            const dataUrl = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result ?? ""));
              reader.readAsDataURL(file);
            });
            const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
            showToast(`"${file.name}" parece escaneado — será lido por visão na nuvem.`);
            added.push({ name: file.name, mimeType: "application/pdf", dataBase64: base64 });
          }
        } catch {
          if (!isGuest && file.size <= 6 * 1024 * 1024) {
            const dataUrl = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result ?? ""));
              reader.readAsDataURL(file);
            });
            const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
            added.push({ name: file.name, mimeType: "application/pdf", dataBase64: base64 });
          } else {
            showToast(`Não consegui ler o PDF "${file.name}".`);
          }
        }
        continue;
      }

      if (file.size > 6 * 1024 * 1024) {
        showToast(`"${file.name}" passa do limite de 6 MB para anexo direto.`);
        continue;
      }
      if (file.type.startsWith("image/")) {
        if (preferOfflineOcr) {
          // OCR 100% offline no navegador para fotos de caderno, lousa, recibos e livros!
          try {
            let lastOcrToast = 0;
            showToast(`Lendo texto da imagem "${file.name}" offline...`);
            const ocrText = await extractTextFromImageOffline(file, (pct) => {
              const nowMs = Date.now();
              if (nowMs - lastOcrToast > 1100 || pct >= 100) {
                lastOcrToast = nowMs;
                showToast(`OCR offline em "${file.name}" (${pct}%)...`);
              }
            });
            if (ocrText.trim()) {
              showToast(`Texto extraído de "${file.name}" com sucesso!`);
              added.push({
                name: `${file.name} (OCR)`,
                mimeType: "text/plain",
                text: ocrText.slice(0, 12000),
              });
            } else {
              showToast(`Não encontrei texto legível na imagem "${file.name}".`);
            }
          } catch {
            showToast(`Não foi possível ler o texto de "${file.name}" offline.`);
          }
        } else {
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result ?? ""));
            reader.readAsDataURL(file);
          });
          const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
          added.push({ name: file.name, mimeType: file.type, dataBase64: base64 });
        }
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
      setVoiceMode((cur) => {
        if (cur === "MEETING") {
          showToast("Captação de voz encerrada pelo navegador. Clique em Finalizar para resumir o que foi capturado.");
        }
        return "IDLE";
      });
    };
    try {
      rec.start();
    } catch {
      setVoiceMode("IDLE");
      showToast("Não foi possível iniciar o microfone neste navegador.");
    }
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

  const saveAnswerAsNewNote = (content: string, fallbackTitle?: string) => {
    const clean = content.trim();
    if (!clean) return;
    const headingLine = clean
      .split("\n")
      .map((l) => l.replace(/^[#>*\-\s]+/, "").replace(/\*\*/g, "").trim())
      .find((l) => l.length >= 4 && l.length <= 65);
    const title =
      fallbackTitle?.slice(0, 60) ||
      headingLine ||
      `Nota do SAM · ${new Date().toLocaleDateString("pt-BR")}`;

    const created = createPage({ title, tags: ["sam-ia"], navigate: true });
    const paragraphs = clean
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    let cursorId: string | null = null;
    for (const para of paragraphs) {
      const blk = addBlock(created.id, cursorId, "PARAGRAPH", {}, null, para);
      cursorId = blk.id;
    }
    showToast(`Salvo na nova nota "${created.title}"!`);
  };

  const appendAnswerToActiveNote = (content: string) => {
    const clean = content.trim();
    if (!clean || !currentPage || currentPage.kind === "FOLDER" || currentPage.isLocked) {
      return;
    }
    const pageBlks = blocks
      .filter((b) => b.pageId === currentPage.id && !b.parentBlockId)
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
    let cursorId: string | null = pageBlks[pageBlks.length - 1]?.id ?? null;
    const paragraphs = clean
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    for (const para of paragraphs) {
      const blk = addBlock(currentPage.id, cursorId, "PARAGRAPH", {}, null, para);
      cursorId = blk.id;
    }
    showToast(`Inserido em "${currentPage.title}"!`);
  };

  const sendQuestion = async (
    questionText: string,
    opts?: {
      mode?: "CHAT" | "MEETING_SUMMARY" | "DAILY_BRIEFING" | "WEEKLY_REVIEW" | "VAULT_CLEANUP";
      extraAttachments?: SamAiAttachment[];
      forceEngine?: "cloud" | "local";
      bypassCache?: boolean;
    }
  ) => {
    const trimmed = questionText.trim();
    const allAttachments = [...attachments, ...(opts?.extraAttachments ?? [])];
    if ((!trimmed && allAttachments.length === 0) || loading) return;

    // Captura o cofre da requisição para nunca gravar a resposta no cofre errado se o usuário trocar de cofre
    const requestVaultId = activeVaultId;
    // Garante sempre uma conversa ativa (mesmo em cofres recém-importados ou sem histórico prévio)
    const convId = activeConv?.id ?? createAiConversation();
    const prevConvMessages = activeConv?.messages ?? [];

    const now = new Date().toISOString();
    const displayText =
      trimmed || `Analisar ${allAttachments.map((a) => a.name).join(", ")}`;

    appendAiChatMessage(
      convId,
      {
        id: generateId("msg"),
        role: "user",
        content: displayText,
        attachments: allAttachments.map((a) => ({ name: a.name, mimeType: a.mimeType })),
        createdAt: now,
      },
      requestVaultId
    );

    setInput("");
    setAttachments([]);
    setActionsMenuOpen(false);

    // Trava de privacidade do cofre para TODOS os usuários (convidados e logados, online ou offline)
    if (isVaultPrivate) {
      appendAiChatMessage(
        convId,
        {
          id: generateId("msg"),
          role: "assistant",
          content: `🔒 O cofre **${currentVault?.name ?? "atual"}** está marcado como **Privado** nas configurações (⚙️), então o assistente não lê nenhuma anotação daqui.\n\nPara liberar a leitura, clique em **⚙️** e desmarque a proteção deste cofre.`,
          groundedFound: false,
          confidence: "NONE",
          engineLabel: "Cofre Privado",
          createdAt: new Date().toISOString(),
        },
        requestVaultId
      );
      return;
    }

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

      // Histórico recente desta conversa para perguntas de continuação ("e o dela?")
      const history = prevConvMessages.slice(-8).map((m) => ({
        role: m.role,
        content: m.content.slice(0, 700),
      }));

      const effectiveQ =
        trimmed || "Analise o conteúdo anexo e resuma os pontos principais.";

      // Compacta trechos para o servidor + injeta os trechos mais relevantes dos PDFs indexados (página por página)
      const baseChunks = ragChunks.map(({ embedding: _emb, ...rest }) => rest);
      const pdfRetrieval = await selectRelevantPdfChunksForQuestion({
        workspaceId: activeVaultId,
        question: effectiveQ,
        history,
        pages,
        scopeType,
        scopePageId: effectiveScopePageId,
        topK: 12,
      }).catch(() => ({ chunks: [], indexedDocs: [] }));
      const liteChunks = [...baseChunks, ...pdfRetrieval.chunks];

      const pagesForPayload =
        pdfRetrieval.chunks.some((c) => c.pageId === "__chat_attachment__") &&
        !pages.some((p) => p.id === "__chat_attachment__")
          ? [
              ...pages,
              {
                id: "__chat_attachment__",
                workspaceId: activeVaultId,
                teamspaceId: null,
                parentPageId: null,
                parentDatabaseId: null,
                parentItemPageId: null,
                kind: "NOTE" as const,
                ancestryPath: "/",
                sortOrder: "zz",
                title: "PDF Anexado no Chat",
                visibility: "PRIVATE" as const,
                ownerId: "system",
                iconType: "LUCIDE" as const,
                iconValue: "file",
                coverType: "NONE" as const,
                coverValue: null,
                coverPositionY: 50,
                fontFamily: "SANS" as const,
                smallText: false,
                fullWidth: false,
                isLocked: false,
                isFavorite: false,
                isTemplate: false,
                showBacklinks: false,
                showTableOfContents: false,
                isInTrash: false,
                createdById: "system",
                lastEditedById: "system",
                createdAt: now,
                updatedAt: now,
              },
            ]
          : pages;

      const fullPayload: SamAiPayload = {
        vaultId: activeVaultId,
        vaultName: currentVault?.name ?? "Cofre Atual",
        nowIso: now,
        scopeType,
        scopePageId: effectiveScopePageId,
        activePageId,
        pages: pagesForPayload,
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
        glossaries,
        ragChunks: liteChunks,
        history,
        attachments: allAttachments,
        mode: opts?.mode ?? "CHAT",
      };

      const isOfflineNow =
        typeof navigator !== "undefined" && !navigator.onLine;
      const useCloudLlm =
        !isGuest &&
        !isOfflineNow &&
        aiConfig.configured &&
        (opts?.forceEngine === "cloud" ||
          (opts?.forceEngine !== "local" &&
            (!browserLlm.prefs.preferLocalEngine || !browserLlm.hasWebGpu)));
      const hasVisualAttachments = allAttachments.some((a) => Boolean(a.dataBase64));
      const localTier = browserLlm.loadedTier ?? browserLlm.prefs.selectedTier;

      if (isGuest && hasVisualAttachments) {
        appendAiChatMessage(
          convId,
          {
            id: generateId("msg"),
            role: "assistant",
            content:
              "Para analisar imagens por visão na nuvem, clique em **Entrar com Google** na barra lateral (suas notas locais podem ser importadas!). No Modo Convidado, o SAM usa OCR offline para fotos/PDFs escaneados e lê PDFs com texto 100% no aparelho.",
            groundedFound: false,
            confidence: "NONE",
            engineLabel: "Modo Convidado",
            createdAt: new Date().toISOString(),
          },
          requestVaultId
        );
        return;
      }

      // Em modo Offline/Local (sem anexos visuais), executa busca híbrida local + atalho instantâneo 0-GPU
      if (!useCloudLlm && !isVaultPrivate && !hasVisualAttachments) {
        const retrieval = await runClientPrecisionRetrievalAsync({
          question: effectiveQ,
          payload: fullPayload,
          topK: 6,
        });

        // Otimização #4: Atalho instantâneo (0ms GPU) + Ações seguras + Memória Pessoal 100% offline!
        const instant = tryClientInstantResponse({
          question: effectiveQ,
          payload: fullPayload,
          retrieval,
          readOnly: aiConfig.preferences.readOnly,
        });
        if (instant) {
          // Persiste memória pessoal offline (Convidado ou Logado)
          if (instant.savedMemory) {
            const newMem = {
              id: generateId("mem"),
              text: instant.savedMemory,
              createdAt: new Date().toISOString(),
            };
            const nextMemories = [
              ...aiConfig.memories.filter(
                (m) => m.text.toLowerCase() !== instant.savedMemory!.toLowerCase()
              ),
              newMem,
            ];
            setAiConfig((prev) => ({ ...prev, memories: nextMemories }));
            if (isGuest) {
              saveGuestAiPreferences({
                preferences: aiConfig.preferences,
                memories: nextMemories,
              });
            } else {
              void samFetch("/api/ai/config", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ addMemory: instant.savedMemory }),
              }).catch(() => {});
            }
          }

          appendAiChatMessage(
            convId,
            {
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
            },
            requestVaultId
          );
          if (aiConfig.preferences.voiceReply) {
            speakTextPt(instant.answer);
          }
          return;
        }

        const canUseBrowserLlm = samBrowserLlm.canRunLocallyNow(localTier);

        if (canUseBrowserLlm) {
          const replyMsgId = generateId("msg");
          const tierLabel = BROWSER_LLM_TIERS[localTier].shortLabel;
          const initialStageText =
            browserLlm.status !== "ready"
              ? "Aquecendo a IA local no aparelho..."
              : retrieval.hits.length > 0
                ? `Encontrei ${retrieval.hits.length} trecho${retrieval.hits.length > 1 ? "s" : ""} relevante${retrieval.hits.length > 1 ? "s" : ""} · Escrevendo...`
                : "Analisando suas anotações · Escrevendo...";

          appendAiChatMessage(
            convId,
            {
              id: replyMsgId,
              role: "assistant",
              content: initialStageText,
              citations: retrieval.citations,
              toolProposals: [],
              groundedFound: retrieval.hits.length > 0,
              confidence: retrieval.confidence,
              reasoningSteps: retrieval.reasoningSteps,
              engineLabel: tierLabel,
              pending: true,
              createdAt: new Date().toISOString(),
            },
            requestVaultId
          );

          let flushTimer: ReturnType<typeof setTimeout> | null = null;
          try {
            // Suaviza redesenhos da tela no celular (~12fps) em vez de redesenhar a cada token
            let lastUiFlushAt = 0;
            let pendingPartialText: string | null = null;

            const flushUiToken = () => {
              if (pendingPartialText === null) return;
              const textToPaint = pendingPartialText;
              pendingPartialText = null;
              lastUiFlushAt = Date.now();
              updateAiChatMessage(
                convId,
                replyMsgId,
                { content: textToPaint, pending: true },
                false,
                requestVaultId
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

            const hybridProposals = generated.interrupted
              ? []
              : buildHybridLocalProposal({
                  question: effectiveQ,
                  generatedAnswer: generated.text,
                  activePage: currentPage,
                  readOnly: aiConfig.preferences.readOnly,
                });

            const extraSteps = [...retrieval.reasoningSteps];
            if (generated.fromCache) {
              extraSteps.push("Resposta instantânea do cache local (0 ms, sem usar a GPU).");
            }

            updateAiChatMessage(
              convId,
              replyMsgId,
              {
                content: finalText,
                citations: admitsNotFound ? [] : retrieval.citations,
                toolProposals: hybridProposals,
                groundedFound: !admitsNotFound && retrieval.hits.length > 0,
                confidence: admitsNotFound ? "NONE" : retrieval.confidence,
                reasoningSteps: extraSteps,
                engineLabel: generated.engineLabel,
                pending: false,
              },
              true,
              requestVaultId
            );

            if (aiConfig.preferences.voiceReply && !generated.interrupted) {
              speakTextPt(generated.text);
            }
            return;
          } catch (localErr) {
            if (flushTimer) {
              clearTimeout(flushTimer);
              flushTimer = null;
            }
            const reason =
              localErr instanceof Error ? localErr.message : String(localErr);
            console.error("[SAM BrowserLLM] Falha ao responder:", localErr);

            // Em conta logada online, se a IA local falhar por memória/GPU, faz fallback automático para o servidor
            if (!isGuest && !isOfflineNow) {
              try {
                const fallbackRes = await samFetch("/api/ai/chat", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    question: effectiveQ,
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
                    usedProvider?: string;
                    modelId?: string;
                  };
                  const noteHint =
                    localTier === "standard" || localTier === "advanced"
                      ? `A IA Local ${BROWSER_LLM_TIERS[localTier].modelName} encontrou um limite do aparelho — experimente a **Versão Leve** nas configurações.`
                      : `A IA Local encontrou um erro (${reason.slice(0, 90)}).`;
                  updateAiChatMessage(
                    convId,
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
                      engineLabel: formatEngineLabel(fb.usedProvider, fb.modelId),
                      pending: false,
                    },
                    true,
                    requestVaultId
                  );
                  return;
                }
              } catch {
                // Cai no sintetizador extrativo abaixo
              }
            }

            // Fallback offline/sem servidor: entrega síntese extrativa limpa dos trechos em vez de erro seco!
            const extractive = buildSmartExtractiveAnswer({
              question: effectiveQ,
              retrieval,
              isGuest,
              hasWebGpu: browserLlm.hasWebGpu,
            });
            updateAiChatMessage(
              convId,
              replyMsgId,
              {
                content:
                  retrieval.hits.length > 0
                    ? `${extractive}\n\n_(A IA Local teve um limite temporário: \`${reason.slice(0, 90)}\`.)_`
                    : `A IA Local encontrou um erro neste aparelho: \`${reason.slice(0, 140)}\`.\n\nTente clicar em **Ativar** novamente nas configurações (**⚙️**) ou testar a **Versão Leve**.`,
                citations: retrieval.citations,
                groundedFound: retrieval.hits.length > 0,
                confidence: retrieval.confidence,
                engineLabel: "Síntese Extrativa",
                pending: false,
              },
              true,
              requestVaultId
            );
            return;
          }
        }

        // Sintetizador Extrativo Inteligente (0 GPU): Convidado, Offline ou aparelho sem WebGPU!
        if (isGuest || isOfflineNow || !browserLlm.hasWebGpu) {
          const extractiveAnswer = buildSmartExtractiveAnswer({
            question: effectiveQ,
            retrieval,
            isGuest,
            hasWebGpu: browserLlm.hasWebGpu,
          });
          appendAiChatMessage(
            convId,
            {
              id: generateId("msg"),
              role: "assistant",
              content: extractiveAnswer,
              citations: retrieval.citations,
              toolProposals: buildHybridLocalProposal({
                question: effectiveQ,
                generatedAnswer: extractiveAnswer,
                activePage: currentPage,
                readOnly: aiConfig.preferences.readOnly,
              }),
              groundedFound: retrieval.hits.length > 0,
              confidence: retrieval.confidence,
              reasoningSteps: [
                ...retrieval.reasoningSteps,
                !browserLlm.hasWebGpu
                  ? "Síntese extrativa 0-GPU (navegador sem suporte a WebGPU)."
                  : "Síntese extrativa 100% local (sem chamadas ao servidor).",
              ],
              engineLabel: !browserLlm.hasWebGpu
                ? "Síntese Local (sem WebGPU)"
                : isGuest
                  ? "Síntese Local · Convidado"
                  : "Síntese Local · Offline",
              createdAt: new Date().toISOString(),
            },
            requestVaultId
          );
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
          bypassCache: opts?.bypassCache,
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

      const resolvedEngineLabel = formatEngineLabel(
        data.usedProvider,
        data.modelId
      );

      appendAiChatMessage(
        convId,
        {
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
        },
        requestVaultId
      );

      if (data.savedMemories && data.savedMemories.length > 0) {
        loadConfig();
      }
      if (aiConfig.preferences.voiceReply) {
        speakTextPt(answerText);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        appendAiChatMessage(
          convId,
          {
            id: generateId("msg"),
            role: "assistant",
            content: "_(Resposta interrompida.)_",
            groundedFound: false,
            confidence: "NONE",
            createdAt: new Date().toISOString(),
          },
          requestVaultId
        );
      } else {
        const detail = err instanceof Error ? err.message : "";
        appendAiChatMessage(
          convId,
          {
            id: generateId("msg"),
            role: "assistant",
            content: detail
              ? `Não consegui concluir a resposta agora (${detail.slice(0, 140)}). Pode tentar novamente?`
              : "Tive um probleminha de conexão. Pode tentar perguntar de novo?",
            groundedFound: false,
            confidence: "NONE",
            createdAt: new Date().toISOString(),
          },
          requestVaultId
        );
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

  const activeModelShort = (fallback: string) =>
    (aiConfig.chatModel?.trim() || fallback).replace(/^(?:openai|meta|nvidia|@cf\/meta)\//i, "");

  const providerBadgeLabel = usingCloudEngine
    ? aiConfig.provider === "auto"
      ? `Nuvem · Cascata Automática${
          aiConfig.activeServerProviders && aiConfig.activeServerProviders.length > 0
            ? ` (${aiConfig.activeServerProviders.length} IAs)`
            : ""
        }`
      : aiConfig.provider === "groq"
        ? `Nuvem · Groq (${activeModelShort("gpt-oss-120b")})`
        : aiConfig.provider === "nvidia"
          ? `Nuvem · NVIDIA (${activeModelShort("nemotron-3.5-super-vl-120b")})`
          : aiConfig.provider === "google"
            ? `Nuvem · Gemini (${activeModelShort("gemini-3.5-flash-lite")})`
            : aiConfig.provider === "openrouter"
              ? `Nuvem · OpenRouter (${activeModelShort("free")})`
              : aiConfig.provider === "cloudflare"
                ? `Nuvem · Cloudflare (${activeModelShort("Llama 3.3 70B")})`
                : aiConfig.provider === "cohere"
                  ? `Nuvem · Cohere (${activeModelShort("command-a")})`
                  : aiConfig.provider === "openai"
                    ? `Nuvem · ChatGPT (${activeModelShort("gpt-4o")})`
                    : aiConfig.provider === "anthropic"
                      ? `Nuvem · Claude (${activeModelShort("claude-3.7-sonnet")})`
                      : `Ollama Local · ${activeModelShort("llama3.1")}`
    : browserLlm.status === "downloading"
      ? `IA Local · Baixando ${Math.round(browserLlm.progress * 100)}%`
      : browserLlm.status === "ready" && browserLlm.loadedTier
        ? `IA Local · ${BROWSER_LLM_TIERS[browserLlm.loadedTier].modelName}`
        : browserLlm.hasWebGpu
          ? `IA Local · ${BROWSER_LLM_TIERS[browserLlm.prefs.selectedTier].modelName}${
              browserLlm.cachedTiers[browserLlm.prefs.selectedTier] ? "" : " (desativada)"
            }`
          : "Busca Local (Offline)";

  const engineModeTag = usingCloudEngine
    ? aiConfig.provider === "auto"
      ? "Cascata"
      : aiConfig.provider === "ollama"
        ? "Local"
        : "Manual"
    : "Offline";

  const isVaultPrivate = aiConfig.preferences.blockedVaultIds.includes(activeVaultId);

  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden bg-sam-surface relative",
        embeddedInRightDock
          ? "flex-1 min-h-0 w-full"
          : cn(
              "shrink-0 h-dvh border-l border-sam-border transition-all duration-200",
              expandedWidth ? "w-[480px]" : "w-[380px]"
            )
      )}
    >
      {/* Cabeçalho Clean Único: Abas Dedicadas (Chat | Histórico) + Voltar no Mobile */}
      <div className="h-12 md:h-11 px-3 border-b border-sam-border flex items-center justify-between gap-2 bg-sam-canvas/80 backdrop-blur-xs shrink-0 select-none">
        <div className="flex items-center gap-1.5 min-w-0">
          {/* Botão Voltar intuitivo no celular */}
          <button
            type="button"
            onClick={() => {
              if (settingsOpen) {
                setSettingsOpen(false);
              } else if (historyOpen) {
                setHistoryOpen(false);
              } else {
                setAiPanelOpen(false);
              }
            }}
            className="md:hidden p-2 -ml-1.5 rounded-xl hover:bg-sam-subtle text-sam-ink-secondary active:scale-95"
            title="Voltar"
            aria-label="Voltar"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          {/* Abas Dedicadas: Chat | Histórico */}
          <div className="flex items-center gap-0.5 bg-sam-elevated border border-sam-border rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setHistoryOpen(false);
              }}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-colors",
                !settingsOpen && !historyOpen
                  ? "bg-sam-accent text-sam-accent-fg shadow-2xs"
                  : "text-sam-ink-muted hover:text-sam-ink-primary"
              )}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Chat</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setActionsMenuOpen(false);
                setHistoryOpen(true);
              }}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-colors",
                !settingsOpen && historyOpen
                  ? "bg-sam-accent text-sam-accent-fg shadow-2xs"
                  : "text-sam-ink-muted hover:text-sam-ink-primary"
              )}
            >
              <History className="w-3.5 h-3.5" />
              <span>Histórico</span>
              {aiConversations.length > 1 && (
                <span
                  className={cn(
                    "text-[10px] px-1.5 rounded-full leading-tight",
                    !settingsOpen && historyOpen
                      ? "bg-white/20 text-white"
                      : "bg-sam-subtle text-sam-ink-muted"
                  )}
                >
                  {aiConversations.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Controles essenciais à direita (sem poluição) */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setHistoryOpen(false);
              setActionsMenuOpen(false);
              createAiConversation("WORKSPACE");
            }}
            className="p-2 md:p-1.5 rounded-xl md:rounded-lg hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary transition-colors"
            title="Nova conversa"
            aria-label="Nova conversa"
          >
            <MessageSquarePlus className="w-4 h-4 md:w-3.5 md:h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setHistoryOpen(false);
              setActionsMenuOpen(false);
              setSettingsOpen((v) => !v);
            }}
            className={cn(
              "p-2 md:p-1.5 rounded-xl md:rounded-lg hover:bg-sam-subtle transition-colors",
              settingsOpen
                ? "bg-sam-accent-soft text-sam-accent"
                : "text-sam-ink-muted hover:text-sam-ink-primary"
            )}
            title="Configurações da IA"
            aria-label="Configurações da IA"
          >
            <Settings className="w-4 h-4 md:w-3.5 md:h-3.5" />
          </button>

          {!embeddedInRightDock && (
            <button
              type="button"
              onClick={() => setExpandedWidth((v) => !v)}
              className="hidden md:inline-flex p-1.5 rounded-lg hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
              title={expandedWidth ? "Reduzir painel" : "Ampliar chat"}
            >
              {expandedWidth ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setAiPanelOpen(false)}
            className="hidden md:inline-flex p-1.5 rounded-lg hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
            title="Recolher Assistente"
            aria-label="Fechar Assistente"
          >
            <PanelRightClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TELA 1: CONFIGURAÇÕES                                             */}
      {/* ================================================================= */}
      {settingsOpen ? (
        <AiSettingsDrawer
          config={aiConfig}
          vaults={vaultsMeta}
          onUpdated={(patch) => setAiConfig((cur) => ({ ...cur, ...patch }))}
          onRefresh={loadConfig}
          onClose={() => setSettingsOpen(false)}
        />
      ) : historyOpen ? (
        /* =============================================================== */
        /* TELA 2: ABA DEDICADA DE HISTÓRICO DE CHATS                      */
        /* =============================================================== */
        <div className="flex-1 min-h-0 flex flex-col bg-sam-surface overflow-hidden">
          <div className="p-3.5 space-y-2.5 border-b border-sam-border/70 bg-sam-canvas/40 shrink-0">
            <button
              type="button"
              onClick={() => {
                createAiConversation("WORKSPACE");
                setHistoryOpen(false);
              }}
              className="w-full py-2.5 px-3.5 rounded-xl bg-sam-accent hover:bg-sam-accent-hover text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-2xs"
            >
              <MessageSquarePlus className="w-4 h-4" />
              <span>Nova conversa</span>
            </button>

            <div className="flex items-center gap-2 bg-sam-elevated border border-sam-border focus-within:border-sam-accent rounded-xl px-3 py-2">
              <Search className="w-3.5 h-3.5 text-sam-ink-muted shrink-0" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar conversas anteriores..."
                className="flex-1 bg-transparent text-sm md:text-xs text-sam-ink-primary placeholder:text-sam-ink-muted focus:outline-none min-w-0"
              />
              {historySearch && (
                <button
                  type="button"
                  onClick={() => setHistorySearch("")}
                  className="text-sam-ink-muted hover:text-sam-ink-primary"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 pb-safe space-y-2">
            {filteredConversations.length === 0 ? (
              <div className="py-12 text-center space-y-1.5 text-xs text-sam-ink-muted">
                <MessageSquare className="w-6 h-6 mx-auto opacity-40" />
                <p>Nenhuma conversa encontrada.</p>
              </div>
            ) : (
              filteredConversations.map((c) => {
                const isActive = c.id === activeConv?.id;
                const firstUserMsg = c.messages.find((m) => m.role === "user");
                const lastMsg = c.messages[c.messages.length - 1];
                const displayTitle =
                  c.title &&
                  c.title !== "Conversa com o Assistente" &&
                  c.title !== "Nova conversa"
                    ? c.title
                    : firstUserMsg?.content.slice(0, 48) || "Nova conversa";
                const userTurns = c.messages.filter((m) => m.role === "user").length;

                return (
                  <div
                    key={c.id}
                    onClick={() => {
                      setActiveAiConversationId(c.id);
                      setHistoryOpen(false);
                    }}
                    className={cn(
                      "group p-3 rounded-xl border cursor-pointer transition-all flex items-start justify-between gap-2.5",
                      isActive
                        ? "border-sam-accent bg-sam-accent-soft/30"
                        : "border-sam-border bg-sam-elevated hover:border-sam-accent/40 hover:bg-sam-subtle/40"
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[13px] md:text-xs text-sam-ink-primary truncate">
                          {displayTitle}
                        </span>
                        {isActive && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-sam-accent text-sam-accent-fg font-medium shrink-0">
                            Atual
                          </span>
                        )}
                      </div>

                      {lastMsg && (
                        <p className="text-[11px] text-sam-ink-muted line-clamp-1">
                          {lastMsg.content.replace(/\*\*|__|`/g, "")}
                        </p>
                      )}

                      <div className="flex items-center gap-2 text-[10px] text-sam-ink-faint pt-0.5">
                        <span>{formatChatTime(c.updatedAt)}</span>
                        <span>•</span>
                        <span>
                          {userTurns === 0
                            ? "Sem perguntas"
                            : `${userTurns} pergunta${userTurns > 1 ? "s" : ""}`}
                        </span>
                      </div>
                    </div>

                    {aiConversations.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteAiConversation(c.id);
                        }}
                        className="p-2 md:p-1.5 rounded-lg text-sam-ink-muted hover:text-rose-500 hover:bg-rose-500/10 md:opacity-0 md:group-hover:opacity-100 transition-all shrink-0"
                        title="Apagar conversa"
                        aria-label="Apagar conversa"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* =============================================================== */
        /* TELA 3: CHAT CLEAN (DESKTOP + MOBILE INTUITIVO)                 */
        /* =============================================================== */
        <>
          {/* Faixa enxuta e sempre visível mostrando qual IA e modo estão ativos */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="w-full px-3 py-1.5 border-b border-sam-border/60 bg-sam-canvas/45 hover:bg-sam-subtle/60 flex items-center justify-between gap-2 text-[11px] transition-colors shrink-0 text-left"
            title="Clique para trocar o provedor, modelo ou modo (Nuvem / Local / Cascata)"
          >
            <span className="flex items-center gap-1.5 min-w-0 text-sam-ink-secondary">
              {usingCloudEngine && aiConfig.provider !== "ollama" ? (
                <Cloud className="w-3.5 h-3.5 text-sam-accent shrink-0" />
              ) : (
                <Cpu className="w-3.5 h-3.5 text-sam-accent shrink-0" />
              )}
              <span className="font-medium text-sam-ink-primary truncate">
                {providerBadgeLabel}
              </span>
              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-sam-accent-soft/60 text-sam-accent font-medium shrink-0">
                {engineModeTag}
              </span>
            </span>
            <span className="flex items-center gap-0.5 text-[10px] text-sam-ink-muted shrink-0">
              <span>Trocar</span>
              <ChevronRight className="w-3 h-3" />
            </span>
          </button>

          {/* Aviso de Cofre Privado (só aparece se bloqueado) */}
          {isVaultPrivate && (
            <div className="mx-3 mt-2.5 px-3 py-2 rounded-xl bg-sam-subtle border border-sam-border text-[11px] text-sam-ink-secondary flex items-center justify-between gap-2 shrink-0">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0 text-sam-accent" />
                <span>Cofre protegido (IA não lê).</span>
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

          {/* Barra enxuta de download da IA local (só quando baixando ou erro) */}
          {!usingCloudEngine &&
            (browserLlm.status === "downloading" ||
              (browserLlm.status === "error" && browserLlm.errorMessage)) && (
              <div className="mx-3 mt-2.5 p-2.5 rounded-xl bg-sam-elevated border border-sam-border space-y-1.5 text-[11px] shrink-0">
                {browserLlm.status === "downloading" ? (
                  <>
                    <div className="flex items-center justify-between text-[11px] text-sam-ink-secondary">
                      <span className="truncate flex items-center gap-1.5">
                        <Loader2 className="w-3 h-3 animate-spin text-sam-accent shrink-0" />
                        <span className="truncate">{browserLlm.progressText}</span>
                      </span>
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
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-sam-ink-secondary">
                    <span className="truncate">{browserLlm.errorMessage}</span>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="text-sam-accent font-medium underline shrink-0"
                    >
                      Ajustar
                    </button>
                  </div>
                )}
              </div>
            )}

          {/* Área de Mensagens (ou Boas-Vindas Minimalistas quando o chat é novo) */}
          <div
            style={{ backgroundColor: "var(--sam-chat-panel-bg)" }}
            className="flex-1 overflow-y-auto px-3.5 md:px-4 py-4 space-y-4"
          >
            {!hasUserMessages ? (
              <div className="min-h-full flex flex-col justify-center items-center text-center px-2 py-6 space-y-5">
                <div className="space-y-2 flex flex-col items-center">
                  <SamLogo size={44} showWordmark={false} />
                  <h2 className="font-serif text-lg md:text-base font-semibold text-sam-ink-primary">
                    Como posso ajudar?
                  </h2>
                </div>

                {/* Card discreto para ativar IA Offline quando não há nuvem ativa */}
                {!usingCloudEngine &&
                  browserLlm.status !== "ready" &&
                  browserLlm.status !== "downloading" &&
                  !dismissedLocalCard && (
                    <div className="w-full max-w-xs p-3 rounded-2xl bg-sam-elevated border border-sam-border text-left space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-medium text-sam-ink-primary">
                          <Cpu className="w-3.5 h-3.5 text-sam-accent" />
                          <span>
                            {browserLlm.hasWebGpu
                              ? "IA Offline disponível"
                              : "IA Offline indisponível"}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setDismissedLocalCard(true)}
                          className="p-0.5 text-sam-ink-muted hover:text-sam-ink-primary"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-[11px] text-sam-ink-muted leading-snug">
                        {browserLlm.hasWebGpu
                          ? `Baixe 1x (${BROWSER_LLM_TIERS[browserLlm.prefs.selectedTier].modelName}) para respostas completas sem internet.`
                          : "Este navegador não suporta WebGPU. Use a nuvem gratuita ou configure em ⚙️."}
                      </p>
                      <div className="flex items-center gap-1.5 pt-0.5">
                        {browserLlm.hasWebGpu && (
                          <button
                            type="button"
                            onClick={() =>
                              samBrowserLlm.loadTier(browserLlm.prefs.selectedTier)
                            }
                            className="flex-1 py-1.5 px-2.5 rounded-xl bg-sam-accent text-sam-accent-fg text-[11px] font-medium flex items-center justify-center gap-1.5"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>
                              {browserLlm.cachedTiers[browserLlm.prefs.selectedTier]
                                ? "Ativar agora"
                                : "Baixar IA"}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSettingsOpen(true)}
                          className="py-1.5 px-2.5 rounded-xl bg-sam-subtle text-sam-ink-secondary text-[11px]"
                        >
                          Opções
                        </button>
                      </div>
                    </div>
                  )}

                {/* Sugestões limpas iniciais (somem automaticamente após a 1ª pergunta) */}
                <div className="w-full max-w-xs grid grid-cols-1 gap-2">
                  {suggestions.map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => sendQuestion(sug)}
                      className="w-full text-left px-3.5 py-2.5 rounded-xl bg-sam-elevated hover:bg-sam-subtle border border-sam-border/80 hover:border-sam-accent/40 text-xs text-sam-ink-primary transition-colors flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{sug}</span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-sam-ink-muted shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              activeConv?.messages.map((msg, msgIdx) => {
                // Oculta a mensagem automática inicial de saudação quando já existem perguntas reais
                if (
                  msgIdx === 0 &&
                  msg.role === "assistant" &&
                  (msg.id.startsWith("msg_welcome_") || msg.id.startsWith("msg_init_"))
                ) {
                  return null;
                }

                const showReason = Boolean(expandedReasonMsgIds[msg.id]);
                const bubbleShapeClass =
                  chatBubbleStyle === "CARD"
                    ? "rounded-sam-sm"
                    : chatBubbleStyle === "SOFT"
                      ? "rounded-3xl"
                      : chatBubbleStyle === "MINIMAL"
                        ? "rounded-sam-sm !border-transparent !shadow-none !bg-transparent px-1"
                        : msg.role === "user"
                          ? "rounded-2xl rounded-br-sm"
                          : "rounded-2xl rounded-bl-sm";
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
                        "px-3.5 py-2.5 text-[14px] md:text-[13px] leading-relaxed max-w-[92%]",
                        bubbleShapeClass,
                        msg.role === "assistant" &&
                          chatBubbleStyle !== "MINIMAL" &&
                          "border border-sam-border/80 shadow-2xs"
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

                    {/* Fontes compactas em pílulas (PDFs anexados no chat não tentam abrir página inexistente) */}
                    {msg.citations && msg.citations.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 px-0.5">
                        {msg.citations.map((cit) =>
                          cit.pageId === "__chat_attachment__" ? (
                            <span
                              key={`${msg.id}_cit_${cit.citationIndex}`}
                              title={cit.quoteSnippet}
                              className="inline-flex items-center gap-1 max-w-[230px] px-2.5 py-1 rounded-full bg-sam-subtle border border-sam-border text-[11px] text-sam-ink-secondary cursor-default"
                            >
                              <Paperclip className="w-3 h-3 shrink-0 opacity-75" />
                              <span className="truncate">{cit.pageTitle}</span>
                            </span>
                          ) : (
                            <button
                              key={`${msg.id}_cit_${cit.citationIndex}`}
                              type="button"
                              onClick={(e) =>
                                openPageInTab(cit.pageId, {
                                  highlightBlockId: cit.blockId,
                                  inNewTab: e.ctrlKey || e.metaKey,
                                })
                              }
                              title={cit.quoteSnippet}
                              className="inline-flex items-center gap-1 max-w-[210px] px-2.5 py-1 rounded-full bg-sam-elevated hover:bg-sam-accent-soft/40 border border-sam-border hover:border-sam-accent/40 text-[11px] text-sam-ink-secondary hover:text-sam-accent transition-colors"
                            >
                              <FileText className="w-3 h-3 shrink-0 opacity-75" />
                              <span className="truncate">{cit.pageTitle}</span>
                              <ArrowUpRight className="w-3 h-3 shrink-0 opacity-60" />
                            </button>
                          )
                        )}
                      </div>
                    )}

                    {/* Linha discreta de ações da resposta (limpa e sem poluição) */}
                    {msg.role === "assistant" && !msg.pending && (() => {
                      const prevUserMsg = [...(activeConv?.messages.slice(0, msgIdx) ?? [])]
                        .reverse()
                        .find((m) => m.role === "user");
                      const isLocalReply = Boolean(
                        msg.engineLabel &&
                          /(IA Local|Síntese|Instantâneo|Offline|Convidado|Busca Local)/i.test(
                            msg.engineLabel
                          )
                      );
                      return (
                      <div className="flex flex-wrap items-center gap-1 px-1 text-[10px] text-sam-ink-faint">
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyTextSafely(msg.content);
                            if (ok) {
                              setCopiedMsgId(msg.id);
                              setTimeout(() => setCopiedMsgId(null), 1500);
                            } else {
                              showToast("Não foi possível copiar neste navegador.");
                            }
                          }}
                          className="p-1.5 md:p-1 rounded-lg hover:bg-sam-subtle hover:text-sam-ink-primary transition-colors"
                          title="Copiar resposta"
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="w-3.5 h-3.5 md:w-3 md:h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 md:w-3 md:h-3" />
                          )}
                        </button>

                        {!aiConfig.preferences.readOnly && (
                          <button
                            type="button"
                            onClick={() =>
                              saveAnswerAsNewNote(msg.content, prevUserMsg?.content)
                            }
                            className="p-1.5 md:p-1 rounded-lg hover:bg-sam-subtle hover:text-sam-ink-primary transition-colors"
                            title="Salvar resposta como nova nota"
                          >
                            <FilePlus2 className="w-3.5 h-3.5 md:w-3 md:h-3" />
                          </button>
                        )}

                        {!aiConfig.preferences.readOnly &&
                          currentPage &&
                          currentPage.kind !== "FOLDER" &&
                          !currentPage.isLocked && (
                            <button
                              type="button"
                              onClick={() => appendAnswerToActiveNote(msg.content)}
                              className="p-1.5 md:p-1 rounded-lg hover:bg-sam-subtle hover:text-sam-ink-primary transition-colors"
                              title={`Inserir na nota "${currentPage.title}"`}
                            >
                              <CornerDownLeft className="w-3.5 h-3.5 md:w-3 md:h-3" />
                            </button>
                          )}

                        {prevUserMsg && !loading && (
                          <button
                            type="button"
                            onClick={() => {
                              samBrowserLlm.clearReplyCache();
                              void sendQuestion(prevUserMsg.content, {
                                bypassCache: true,
                              });
                            }}
                            className="p-1.5 md:p-1 rounded-lg hover:bg-sam-subtle hover:text-sam-ink-primary transition-colors"
                            title="Refazer resposta"
                          >
                            <RotateCcw className="w-3.5 h-3.5 md:w-3 md:h-3" />
                          </button>
                        )}

                        {prevUserMsg &&
                          !loading &&
                          isLocalReply &&
                          !isGuest &&
                          aiConfig.configured && (
                            <button
                              type="button"
                              onClick={() =>
                                void sendQuestion(prevUserMsg.content, {
                                  forceEngine: "cloud",
                                  bypassCache: true,
                                })
                              }
                              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg hover:bg-sam-accent-soft/60 text-sam-accent transition-colors"
                              title="Tentar esta mesma pergunta na IA na Nuvem"
                            >
                              <Cloud className="w-3 h-3" />
                              <span>Nuvem</span>
                            </button>
                          )}

                        <button
                          type="button"
                          onClick={() => {
                            if (speakingMsgId === msg.id) {
                              window.speechSynthesis?.cancel();
                              setSpeakingMsgId(null);
                            } else {
                              setSpeakingMsgId(msg.id);
                              speakTextPt(msg.content, () => {
                                setSpeakingMsgId((cur) =>
                                  cur === msg.id ? null : cur
                                );
                              });
                            }
                          }}
                          className={cn(
                            "p-1.5 md:p-1 rounded-lg hover:bg-sam-subtle hover:text-sam-ink-primary transition-colors",
                            speakingMsgId === msg.id && "text-sam-accent"
                          )}
                          title="Ouvir resposta"
                        >
                          <Volume2 className="w-3.5 h-3.5 md:w-3 md:h-3" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            activeConv &&
                            setAiMessageFeedback(
                              activeConv.id,
                              msg.id,
                              msg.feedback === "UP" ? null : "UP"
                            )
                          }
                          className={cn(
                            "p-1.5 md:p-1 rounded-lg hover:bg-sam-subtle transition-colors",
                            msg.feedback === "UP" && "text-emerald-500"
                          )}
                          title="Útil"
                        >
                          <ThumbsUp className="w-3.5 h-3.5 md:w-3 md:h-3" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            activeConv &&
                            setAiMessageFeedback(
                              activeConv.id,
                              msg.id,
                              msg.feedback === "DOWN" ? null : "DOWN"
                            )
                          }
                          className={cn(
                            "p-1.5 md:p-1 rounded-lg hover:bg-sam-subtle transition-colors",
                            msg.feedback === "DOWN" && "text-rose-500"
                          )}
                          title="Pode melhorar"
                        >
                          <ThumbsDown className="w-3.5 h-3.5 md:w-3 md:h-3" />
                        </button>

                        {msg.reasoningSteps && msg.reasoningSteps.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReasonMsgIds((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }))
                            }
                            className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-lg hover:bg-sam-subtle hover:text-sam-ink-primary transition-colors"
                            title="Ver detalhes da resposta"
                          >
                            <Info className="w-3 h-3" />
                            <span>Detalhes</span>
                            {showReason ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                        )}

                        {msg.engineLabel && (
                          <span className="ml-auto text-[10px] text-sam-ink-faint truncate max-w-[130px]">
                            {msg.engineLabel}
                          </span>
                        )}
                      </div>
                      );
                    })()}

                    {/* Detalhes expansíveis sob demanda */}
                    {showReason && msg.reasoningSteps && (
                      <div className="mx-1 px-3 py-2 rounded-xl bg-sam-canvas border border-sam-border/80 text-[11px] text-sam-ink-secondary space-y-1">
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
                                  activeConv &&
                                  confirmAiToolProposal(activeConv.id, msg.id, tp.id)
                                }
                                className="flex-1 py-2 md:py-1.5 px-3 rounded-xl md:rounded-lg bg-sam-accent text-white font-medium hover:bg-sam-accent-hover flex items-center justify-center gap-1.5"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Aplicar
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  activeConv &&
                                  rejectAiToolProposal(activeConv.id, msg.id, tp.id)
                                }
                                className="py-2 md:py-1.5 px-3 rounded-xl md:rounded-lg bg-sam-subtle text-sam-ink-secondary hover:text-sam-ink-primary"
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
                                  activeConv &&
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
              })
            )}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-sam-ink-muted px-2 py-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sam-accent" />
                <span>Pensando...</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Banner de Gravação de Reunião Ao Vivo */}
          {voiceMode === "MEETING" && (
            <div className="mx-3 mb-2 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/35 space-y-2 text-xs shrink-0">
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
                  Finalizar
                </button>
              </div>
              <div className="text-[11px] text-sam-ink-secondary max-h-20 overflow-y-auto">
                {meetingTranscript || "Pode falar normalmente — vou transcrevendo aqui..."}
              </div>
            </div>
          )}

          {/* Menu Unificado "+" (Bottom Sheet no Celular / Popover limpo no Desktop) */}
          {actionsMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40 bg-black/30 md:bg-transparent"
                onClick={() => setActionsMenuOpen(false)}
              />
              <div className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl pb-safe md:absolute md:inset-x-3 md:bottom-[72px] md:rounded-2xl md:pb-2 bg-sam-elevated border border-sam-border shadow-xl p-3 space-y-3 text-xs animate-sam-spring-in max-h-[75dvh] overflow-y-auto">
                <div className="w-9 h-1 rounded-full bg-sam-border mx-auto md:hidden" />

                {/* Escopo da conversa (1 toque) */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted px-1">
                    Onde o assistente busca
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (activeConv) updateAiConversationScope(activeConv.id, "WORKSPACE");
                        setActionsMenuOpen(false);
                      }}
                      className={cn(
                        "py-2 px-2.5 rounded-xl border text-xs font-medium transition-colors",
                        scopeType === "WORKSPACE"
                          ? "border-sam-accent bg-sam-accent-soft/45 text-sam-accent"
                          : "border-sam-border bg-sam-surface text-sam-ink-secondary"
                      )}
                    >
                      Todo o cofre
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeConv) {
                          updateAiConversationScope(
                            activeConv.id,
                            "PAGE_SUBTREE",
                            activePageId,
                            null
                          );
                        }
                        setActionsMenuOpen(false);
                      }}
                      className={cn(
                        "py-2 px-2.5 rounded-xl border text-xs font-medium transition-colors truncate",
                        scopeType === "PAGE_SUBTREE"
                          ? "border-sam-accent bg-sam-accent-soft/45 text-sam-accent"
                          : "border-sam-border bg-sam-surface text-sam-ink-secondary"
                      )}
                    >
                      Só esta nota
                    </button>
                  </div>
                </div>

                {/* Anexar + Ações Rápidas */}
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted px-1">
                    Ferramentas e atalhos
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 gap-0.5">
                    <QuickActionRow
                      icon={<Paperclip className="w-3.5 h-3.5 text-sam-accent" />}
                      title="Anexar foto, PDF ou arquivo"
                      subtitle="Analisar imagens, recibos e textos"
                      onClick={() => {
                        setActionsMenuOpen(false);
                        fileInputRef.current?.click();
                      }}
                    />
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
                      icon={<Sparkles className="w-3.5 h-3.5 text-sam-ink-secondary" />}
                      title="Limpar e organizar cofre"
                      subtitle="Notas soltas, vazias e sugestões"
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
                </div>
              </div>
            </>
          )}

          {/* Área de Entrada Limpa e Confortável (sem barra de sugestões poluindo) */}
          <div className="p-3 pb-safe border-t border-sam-border/80 bg-sam-canvas/90 space-y-2 shrink-0">
            {/* Pílulas ativas discretas (só aparecem quando há filtro/anexo/só-ler) */}
            {(scopeType === "PAGE_SUBTREE" ||
              aiConfig.preferences.readOnly ||
              attachments.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {scopeType === "PAGE_SUBTREE" && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sam-accent-soft/60 text-sam-accent text-[10px] font-medium">
                    <span className="truncate max-w-[160px]">
                      Só: {currentPage?.title ?? "esta nota"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        activeConv &&
                        updateAiConversationScope(activeConv.id, "WORKSPACE")
                      }
                      title="Voltar para todo o cofre"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}

                {aiConfig.preferences.readOnly && (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px]"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Só ler</span>
                  </button>
                )}

                {attachments.map((att, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sam-subtle border border-sam-border text-[10px] text-sam-ink-primary"
                  >
                    <Paperclip className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate max-w-[130px]">{att.name}</span>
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
              className="flex items-center gap-1.5 border border-sam-border focus-within:border-sam-accent rounded-2xl px-2 py-1.5 shadow-2xs"
            >
              <button
                type="button"
                onClick={() => setActionsMenuOpen((v) => !v)}
                className={cn(
                  "p-2 md:p-1.5 rounded-full shrink-0 transition-colors",
                  actionsMenuOpen
                    ? "bg-sam-accent text-sam-accent-fg"
                    : "text-sam-ink-muted hover:text-sam-ink-primary hover:bg-sam-subtle"
                )}
                title="Anexar, escopo e ações rápidas"
                aria-label="Mais opções"
              >
                <Plus className={cn("w-4 h-4 transition-transform", actionsMenuOpen && "rotate-45")} />
              </button>

              <textarea
                rows={1}
                data-sam-native-undo="true"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.currentTarget.style.height = "auto";
                  e.currentTarget.style.height = `${Math.min(
                    e.currentTarget.scrollHeight,
                    128
                  )}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if ((input.trim() || attachments.length > 0) && !loading) {
                      const form = e.currentTarget.form;
                      e.currentTarget.style.height = "auto";
                      form?.requestSubmit();
                    }
                  }
                }}
                placeholder={
                  scopeType === "PAGE_SUBTREE"
                    ? `Pergunte sobre "${currentPage?.title ?? "esta nota"}"...`
                    : "Mensagem para o SAM..."
                }
                className="flex-1 bg-transparent py-1.5 md:py-1 text-[15px] md:text-xs text-sam-ink-primary placeholder:text-sam-ink-muted focus:outline-none min-w-0 resize-none max-h-32 overflow-y-auto leading-snug"
              />

              <button
                type="button"
                onClick={() => startVoice("DICTATE")}
                className={cn(
                  "p-2 md:p-1.5 rounded-full shrink-0 transition-colors",
                  voiceMode === "DICTATE"
                    ? "bg-rose-500 text-white animate-pulse"
                    : "text-sam-ink-muted hover:text-sam-ink-primary hover:bg-sam-subtle"
                )}
                title={voiceMode === "DICTATE" ? "Parar ditado" : "Falar por voz"}
              >
                {voiceMode === "DICTATE" ? (
                  <MicOff className="w-4 h-4 md:w-3.5 md:h-3.5" />
                ) : (
                  <Mic className="w-4 h-4 md:w-3.5 md:h-3.5" />
                )}
              </button>

              {loading ? (
                <button
                  type="button"
                  onClick={handleStopGeneration}
                  className="p-2.5 md:p-2 rounded-full bg-rose-600 text-white hover:bg-rose-700 transition-colors shrink-0"
                  title="Parar geração"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() && attachments.length === 0}
                  className="p-2.5 md:p-2 rounded-full bg-sam-accent text-sam-accent-fg hover:opacity-90 disabled:opacity-35 transition-opacity shrink-0"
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
