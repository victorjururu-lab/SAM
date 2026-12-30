"use client";

import React, { useState } from "react";
import {
  Brain,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type { SamVaultMeta } from "@/types/workspace";
import { cn, generateId } from "@/lib/utils/cn";
import { samFetch } from "@/lib/firebase/client";
import { useSamAuth } from "@/components/auth/sam-auth-gate";
import { saveGuestAiPreferences } from "@/lib/storage/guest-storage";
import { SamVaultIcon } from "@/components/brand/sam-item-icon";
import {
  BROWSER_LLM_TIERS,
  samBrowserLlm,
  useBrowserLlmState,
  type BrowserLlmTier,
} from "@/lib/ai/browser-llm";
import {
  samLocalEmbeddings,
  useLocalEmbeddingsState,
} from "@/lib/ai/rag/local-embeddings";

export interface ClientAiConfigState {
  configured: boolean;
  provider:
    | "auto"
    | "groq"
    | "nvidia"
    | "google"
    | "openrouter"
    | "cloudflare"
    | "cohere"
    | "openai"
    | "anthropic"
    | "ollama";
  chatModel: string;
  fastModel: string;
  ollamaBaseUrl: string;
  serverDefaultActive?: boolean;
  activeServerProviders?: string[];
  maskedKeys: {
    groq: string | null;
    nvidia: string | null;
    google: string | null;
    openrouter: string | null;
    cloudflare: string | null;
    cohere: string | null;
    openai: string | null;
    anthropic: string | null;
  };
  preferences: {
    readOnly: boolean;
    answerLength: "SHORT" | "DETAILED";
    voiceReply: boolean;
    blockedVaultIds: string[];
  };
  memories: Array<{ id: string; text: string; createdAt: string }>;
}

interface AiSettingsDrawerProps {
  config: ClientAiConfigState;
  vaults: SamVaultMeta[];
  onUpdated: (next: Partial<ClientAiConfigState>) => void;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}

type SettingsView = "HOME" | "CLOUD" | "LOCAL" | "BEHAVIOR" | "PRIVACY";

const PROVIDERS: Array<{
  id: ClientAiConfigState["provider"];
  label: string;
  shortLabel: string;
  hint: string;
  defaultModel: string;
  keyUrl?: string;
  keyLinkLabel?: string;
}> = [
  {
    id: "auto",
    label: "Automático (Recomendado)",
    shortLabel: "Automático",
    hint: "Alterna sozinho entre as IAs prontas para você nunca ficar sem resposta",
    defaultModel: "automático",
  },
  {
    id: "groq",
    label: "Groq (GPT-OSS 120B)",
    shortLabel: "Groq",
    hint: "Ultra-rápida · ótima para respostas ágeis e tarefas",
    defaultModel: "openai/gpt-oss-120b",
    keyUrl: "https://console.groq.com/keys",
    keyLinkLabel: "Criar chave na Groq",
  },
  {
    id: "nvidia",
    label: "NVIDIA NIM (Nemotron 3.5 120B)",
    shortLabel: "NVIDIA",
    hint: "Raciocínio avançado · boa para perguntas complexas",
    defaultModel: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    keyUrl: "https://build.nvidia.com/explore/discover",
    keyLinkLabel: "Obter chave na NVIDIA",
  },
  {
    id: "google",
    label: "Google Gemini",
    shortLabel: "Gemini",
    hint: "Rápido · lê fotos e PDFs",
    defaultModel: "gemini-3.5-flash-lite",
    keyUrl: "https://aistudio.google.com/apikey",
    keyLinkLabel: "Abrir Google AI Studio",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    hint: "Variedade de modelos abertos · uso geral",
    defaultModel: "openrouter/free",
    keyUrl: "https://openrouter.ai/settings/keys",
    keyLinkLabel: "Criar chave no OpenRouter",
  },
  {
    id: "cloudflare",
    label: "Cloudflare Workers AI (Llama 3.3 70B)",
    shortLabel: "Cloudflare",
    hint: "Rápida e leve · boa para resumos e dia a dia",
    defaultModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    keyUrl: "https://dash.cloudflare.com/",
    keyLinkLabel: "Abrir Cloudflare Dashboard",
  },
  {
    id: "cohere",
    label: "Cohere (Command A)",
    shortLabel: "Cohere",
    hint: "Ótima para busca nas notas e respostas organizadas",
    defaultModel: "command-a-03-2025",
    keyUrl: "https://dashboard.cohere.com/api-keys",
    keyLinkLabel: "Criar chave na Cohere",
  },
  {
    id: "openai",
    label: "ChatGPT (OpenAI)",
    shortLabel: "ChatGPT",
    hint: "Equilibrado · ótimo para escrita e tarefas",
    defaultModel: "gpt-4o",
  },
  {
    id: "anthropic",
    label: "Claude",
    shortLabel: "Claude",
    hint: "Excelente para textos longos e análise",
    defaultModel: "claude-3-7-sonnet-latest",
  },
  {
    id: "ollama",
    label: "Ollama (no seu PC)",
    shortLabel: "Ollama",
    hint: "Roda no seu computador via servidor local",
    defaultModel: "llama3.1",
  },
];

export function AiSettingsDrawer({
  config,
  vaults,
  onUpdated,
  onRefresh,
  onClose,
}: AiSettingsDrawerProps) {
  const [view, setView] = useState<SettingsView>("HOME");
  const [provider, setProvider] = useState(config.provider);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [chatModel, setChatModel] = useState(config.chatModel);
  const [ollamaUrl, setOllamaUrl] = useState(config.ollamaBaseUrl);
  const [newMemory, setNewMemory] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Array<{
      provider: string;
      label: string;
      modelId: string;
      ok: boolean;
      latencyMs: number;
      detail: string;
    }>
  >([]);
  const [clearingCache, setClearingCache] = useState(false);
  const { isGuest, signInWithGoogle } = useSamAuth();
  const browserLlm = useBrowserLlmState();
  const localEmbed = useLocalEmbeddingsState();

  const activeProviderMeta =
    PROVIDERS.find((p) => p.id === config.provider) ?? PROVIDERS[0];
  const selectedProviderMeta =
    PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];

  const isUsingLocal =
    isGuest || browserLlm.prefs.preferLocalEngine || !config.configured;

  const switchToCloudMode = () => {
    if (isGuest) {
      setView("CLOUD");
      return;
    }
    samBrowserLlm.setPrefs({ preferLocalEngine: false });
    if (!config.configured) {
      setView("CLOUD");
    }
  };

  const switchToLocalMode = () => {
    samBrowserLlm.setPrefs({ preferLocalEngine: true });
    if (browserLlm.status !== "ready") {
      setView("LOCAL");
    }
  };

  const handleClearLocalCache = async () => {
    setClearingCache(true);
    try {
      await Promise.all([
        samBrowserLlm.clearCachedModels(),
        samLocalEmbeddings.clearCache(),
      ]);
      samBrowserLlm.clearReplyCache();
    } catch {
      setStatusMsg("Não foi possível limpar todo o cache local agora.");
    } finally {
      setClearingCache(false);
    }
  };

  const saveProviderSettings = async (overrideProvider?: ClientAiConfigState["provider"]) => {
    const targetProvider = overrideProvider ?? provider;
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await samFetch("/api/ai/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: targetProvider,
          apiKey: apiKeyInput.trim() || undefined,
          chatModel,
          ollamaBaseUrl: targetProvider === "ollama" ? ollamaUrl : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        configured?: boolean;
        provider?: ClientAiConfigState["provider"];
        maskedKeys?: ClientAiConfigState["maskedKeys"];
        serverDefaultActive?: boolean;
      };
      if (res.ok && data.ok) {
        setApiKeyInput("");
        samBrowserLlm.setPrefs({ preferLocalEngine: false });
        onUpdated({
          configured: data.configured,
          provider: data.provider,
          maskedKeys: data.maskedKeys,
          serverDefaultActive: data.serverDefaultActive,
        });
        await onRefresh();
        setStatusMsg("Salvo e ativado!");
      } else {
        setStatusMsg(data.error || "Não consegui salvar esta configuração.");
      }
    } catch {
      setStatusMsg("Não consegui salvar agora.");
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async () => {
    setTesting(true);
    setStatusMsg(null);
    setTestResults([]);
    try {
      const res = await samFetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetProvider: provider,
          apiKey: apiKeyInput.trim() || undefined,
          chatModel: chatModel.trim() || undefined,
          ollamaBaseUrl: ollamaUrl.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        message: string;
        results?: Array<{
          provider: string;
          label: string;
          modelId: string;
          ok: boolean;
          latencyMs: number;
          detail: string;
        }>;
      };
      setStatusMsg(data.message);
      setTestResults(data.results ?? []);
    } catch {
      setStatusMsg("Erro ao testar conexão.");
    } finally {
      setTesting(false);
    }
  };

  const updatePref = async (
    patch: Partial<ClientAiConfigState["preferences"]>
  ) => {
    const prevPrefs = config.preferences;
    const nextPrefs = { ...prevPrefs, ...patch };
    onUpdated({ preferences: nextPrefs });
    if (isGuest) {
      saveGuestAiPreferences({ preferences: nextPrefs, memories: config.memories });
      return;
    }
    try {
      const res = await samFetch("/api/ai/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: nextPrefs }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
    } catch {
      // Reverte a tela para o estado real salvo no servidor (crítico para cofre privado e só-ler)
      onUpdated({ preferences: prevPrefs });
      setStatusMsg("Não foi possível salvar essa preferência no servidor. Tente novamente.");
    }
  };

  const toggleVaultPrivacy = async (vaultId: string) => {
    if (isGuest) {
      const exists = config.preferences.blockedVaultIds.includes(vaultId);
      const nextBlocked = exists
        ? config.preferences.blockedVaultIds.filter((id) => id !== vaultId)
        : [...config.preferences.blockedVaultIds, vaultId];
      const nextPrefs = { ...config.preferences, blockedVaultIds: nextBlocked };
      onUpdated({ preferences: nextPrefs });
      saveGuestAiPreferences({ preferences: nextPrefs, memories: config.memories });
      return;
    }
    try {
      const res = await samFetch("/api/ai/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toggleBlockedVaultId: vaultId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        onUpdated({ preferences: data.preferences });
      } else {
        setStatusMsg("Não foi possível atualizar a privacidade deste cofre.");
      }
    } catch {
      setStatusMsg("Sem conexão para atualizar a privacidade deste cofre.");
    }
  };

  const addMemory = async () => {
    if (!newMemory.trim()) return;
    if (isGuest) {
      const nextMemories = [
        ...config.memories.slice(-24),
        {
          id: generateId("mem"),
          text: newMemory.trim().slice(0, 160),
          createdAt: new Date().toISOString(),
        },
      ];
      setNewMemory("");
      onUpdated({ memories: nextMemories });
      saveGuestAiPreferences({
        preferences: config.preferences,
        memories: nextMemories,
      });
      return;
    }
    try {
      const res = await samFetch("/api/ai/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ addMemory: newMemory.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setNewMemory("");
        onUpdated({ memories: data.memories });
      } else {
        setStatusMsg("Não foi possível salvar essa memória agora.");
      }
    } catch {
      setStatusMsg("Sem conexão para salvar essa memória agora.");
    }
  };

  const removeMemory = async (id: string) => {
    if (isGuest) {
      const nextMemories = config.memories.filter((m) => m.id !== id);
      onUpdated({ memories: nextMemories });
      saveGuestAiPreferences({
        preferences: config.preferences,
        memories: nextMemories,
      });
      return;
    }
    try {
      const res = await samFetch("/api/ai/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ removeMemoryId: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        onUpdated({ memories: data.memories });
      } else {
        setStatusMsg("Não foi possível remover essa memória agora.");
      }
    } catch {
      setStatusMsg("Sem conexão para remover essa memória agora.");
    }
  };

  const currentMasked =
    provider === "ollama" || provider === "auto"
      ? null
      : config.maskedKeys[provider];

  const subTitles: Record<SettingsView, string> = {
    HOME: "Configurações da IA",
    CLOUD: "Nuvem e Chave de API",
    LOCAL: "IA Offline no Aparelho",
    BEHAVIOR: "Estilo e Voz",
    PRIVACY: "Privacidade e Memórias",
  };

  const blockedCount = config.preferences.blockedVaultIds.length;
  const memCount = config.memories.length;

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-sam-surface text-xs">
      {/* Cabeçalho Fixo Limpo com Botão Voltar nos Sub-menus */}
      <div className="h-11 px-3 border-b border-sam-border flex items-center justify-between bg-sam-canvas/70 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {view !== "HOME" && (
            <button
              type="button"
              onClick={() => {
                setView("HOME");
                setStatusMsg(null);
              }}
              className="p-1 -ml-1 rounded-lg hover:bg-sam-subtle text-sam-ink-secondary hover:text-sam-ink-primary flex items-center gap-0.5"
              title="Voltar"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          <span className="font-semibold text-sam-ink-primary truncate">
            {subTitles[view]}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
          title="Voltar para o chat"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Corpo com Rolagem Suave */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {/* ================================================================= */}
        {/* TELA INICIAL ENXUTA (ESCOLHA EM 1 TOQUE + 4 SUB-MENUS)            */}
        {/* ================================================================= */}
        {view === "HOME" && (
          <>
            {/* Seletor Principal: Nuvem vs. Offline (sempre visível e em 1 toque!) */}
            <div className="p-2.5 rounded-xl bg-sam-elevated border border-sam-border space-y-2">
              <div className="text-[11px] font-medium text-sam-ink-primary">
                Onde a IA roda
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={switchToCloudMode}
                  className={cn(
                    "p-2.5 rounded-lg border text-left transition-all space-y-1",
                    !isUsingLocal
                      ? "border-sam-accent bg-sam-accent-soft/45 text-sam-ink-primary"
                      : "border-sam-border bg-sam-surface text-sam-ink-secondary hover:border-sam-accent/40"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <Cloud className="w-4 h-4 text-sam-accent" />
                    {!isUsingLocal && (
                      <Check className="w-3.5 h-3.5 text-sam-accent" />
                    )}
                  </div>
                  <div className="font-semibold text-[11px]">
                    {isGuest ? "Nuvem (Login)" : `Nuvem (${activeProviderMeta.shortLabel})`}
                  </div>
                  <div className="text-[10px] text-sam-ink-muted leading-tight">
                    {isGuest ? "Requer conta Google" : "Rápida · sem travar · 0 MB"}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={switchToLocalMode}
                  className={cn(
                    "p-2.5 rounded-lg border text-left transition-all space-y-1",
                    isUsingLocal
                      ? "border-sam-accent bg-sam-accent-soft/45 text-sam-ink-primary"
                      : "border-sam-border bg-sam-surface text-sam-ink-secondary hover:border-sam-accent/40"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <Cpu className="w-4 h-4 text-sam-ink-secondary" />
                    {isUsingLocal && (
                      <Check className="w-3.5 h-3.5 text-sam-accent" />
                    )}
                  </div>
                  <div className="font-semibold text-[11px]">
                    No aparelho
                  </div>
                  <div className="text-[10px] text-sam-ink-muted leading-tight">
                    {browserLlm.status === "ready" && browserLlm.loadedTier
                      ? BROWSER_LLM_TIERS[browserLlm.loadedTier].modelName
                      : "Offline · baixa 1x"}
                  </div>
                </button>
              </div>

              <div className="text-[10px] text-sam-ink-muted pt-0.5 flex items-center justify-between">
                <span>
                  Em uso:{" "}
                  <strong className="text-sam-ink-primary">
                    {!isUsingLocal
                      ? activeProviderMeta.label
                      : browserLlm.status === "ready" && browserLlm.loadedTier
                        ? BROWSER_LLM_TIERS[browserLlm.loadedTier].shortLabel
                        : "Modo Offline (configure abaixo)"}
                  </strong>
                </span>
              </div>
            </div>

            {/* Sub-menus limpos */}
            <div className="rounded-xl bg-sam-elevated border border-sam-border divide-y divide-sam-border/70 overflow-hidden">
              <MenuRow
                icon={<KeyRound className="w-4 h-4" />}
                title="Provedor e Chave de API"
                subtitle={
                  config.configured
                    ? `${activeProviderMeta.shortLabel} conectada${config.serverDefaultActive ? " (padrão gratuito)" : ""}`
                    : "Groq, Gemini, ChatGPT, Claude ou Ollama"
                }
                onClick={() => setView("CLOUD")}
              />
              <MenuRow
                icon={<Cpu className="w-4 h-4" />}
                title="IA Offline no Aparelho"
                subtitle={
                  browserLlm.status === "ready" && browserLlm.loadedTier
                    ? `Ativa: ${BROWSER_LLM_TIERS[browserLlm.loadedTier].modelName}`
                    : browserLlm.status === "downloading"
                      ? `Baixando... ${Math.round(browserLlm.progress * 100)}%`
                      : "Leve (Gemma 3), Padrão ou Avançada"
                }
                onClick={() => setView("LOCAL")}
              />
              <MenuRow
                icon={<SlidersHorizontal className="w-4 h-4" />}
                title="Estilo das Respostas e Voz"
                subtitle={`${config.preferences.answerLength === "SHORT" ? "Respostas curtas" : "Detalhadas"} · ${config.preferences.readOnly ? "Só ler" : "Pode sugerir ações"}`}
                onClick={() => setView("BEHAVIOR")}
              />
              <MenuRow
                icon={<Lock className="w-4 h-4" />}
                title="Privacidade e Memórias"
                subtitle={`${blockedCount} cofre${blockedCount !== 1 ? "s" : ""} bloqueado${blockedCount !== 1 ? "s" : ""} · ${memCount} memória${memCount !== 1 ? "s" : ""}`}
                onClick={() => setView("PRIVACY")}
              />
            </div>
          </>
        )}

        {/* ================================================================= */}
        {/* SUB-MENU 1: PROVEDOR NA NUVEM E CHAVE DE API                      */}
        {/* ================================================================= */}
        {view === "CLOUD" && isGuest && (
          <div className="p-3.5 rounded-xl bg-sam-elevated border border-sam-border space-y-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-sam-ink-primary">
              <Cloud className="w-4 h-4 text-sam-accent shrink-0" />
              <span>IA na Nuvem gratuita com conta Google</span>
            </div>
            <p className="text-[11px] text-sam-ink-muted leading-relaxed">
              No <strong>Modo Convidado</strong>, suas notas e a IA ficam 100% no seu dispositivo (offline). Para liberar a cascata gratuita na nuvem (Groq, NVIDIA, Gemini, OpenRouter, Cloudflare e Cohere) e sincronizar entre PC e celular, entre com o Google — você poderá importar todas as notas que já criou aqui!
            </p>
            <button
              type="button"
              onClick={() => signInWithGoogle()}
              className="w-full py-2.5 px-3 rounded-xl bg-sam-accent hover:bg-sam-accent-hover text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Entrar com Google</span>
            </button>
          </div>
        )}

        {view === "CLOUD" && !isGuest && (() => {
          const isProviderReady = (p: (typeof PROVIDERS)[number]) =>
            p.id === "ollama"
              ? false
              : p.id === "auto"
                ? Boolean(config.serverDefaultActive || config.configured)
                : Boolean(config.maskedKeys[p.id]);

          const readyProviders = PROVIDERS.filter(isProviderReady);
          const needKeyProviders = PROVIDERS.filter((p) => !isProviderReady(p));

          const renderProviderCard = (
            p: (typeof PROVIDERS)[number],
            ready: boolean
          ) => {
            const active = provider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setProvider(p.id);
                  setChatModel("");
                  setStatusMsg(null);
                }}
                className={cn(
                  "w-full text-left px-3 py-2.5 rounded-xl border transition-colors flex items-center justify-between gap-2",
                  active
                    ? "border-sam-accent bg-sam-accent-soft/35 text-sam-ink-primary"
                    : "border-sam-border bg-sam-elevated text-sam-ink-secondary hover:border-sam-accent/40"
                )}
              >
                <div className="min-w-0">
                  <div className="font-medium text-xs text-sam-ink-primary">
                    {p.label}
                  </div>
                  <div className="text-[10px] text-sam-ink-muted mt-0.5">
                    {p.hint}
                  </div>
                </div>
                {ready ? (
                  <span className="text-[9px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/25 font-medium shrink-0">
                    Pronta
                  </span>
                ) : (
                  <span className="text-[9px] px-2 py-0.5 rounded-full bg-sam-subtle text-sam-ink-faint shrink-0">
                    {p.id === "ollama" ? "Local" : "Chave"}
                  </span>
                )}
              </button>
            );
          };

          return (
            <div className="space-y-3.5">
              <p className="text-[11px] text-sam-ink-muted leading-relaxed">
                Escolha qual IA usar. As opções em{" "}
                <strong className="text-sam-ink-primary">Prontas para usar</strong>{" "}
                já funcionam na hora, sem precisar configurar chave.
              </p>

              {readyProviders.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-500">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    <span>Prontas para usar ({readyProviders.length})</span>
                  </div>
                  {readyProviders.map((p) => renderProviderCard(p, true))}
                </div>
              )}

              {needKeyProviders.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted">
                    <KeyRound className="w-3 h-3" />
                    <span>Requerem chave ou configuração ({needKeyProviders.length})</span>
                  </div>
                  {needKeyProviders.map((p) => renderProviderCard(p, false))}
                </div>
              )}

              {provider === "auto" ? (
                <div className="p-3 rounded-xl bg-sam-elevated border border-sam-border text-[11px] text-sam-ink-secondary space-y-1">
                  <div className="font-medium text-sam-ink-primary">
                    Troca automática entre IAs
                  </div>
                  <p className="text-[10px] text-sam-ink-muted leading-relaxed">
                    Se uma IA ficar indisponível ou atingir o limite momentâneo, o SAM usa automaticamente a próxima opção pronta da fila.
                    {config.activeServerProviders && config.activeServerProviders.length > 0 && (
                      <>
                        {" "}Ativas agora:{" "}
                        <strong className="text-sam-ink-primary">
                          {config.activeServerProviders.join(" → ")}
                        </strong>.
                      </>
                    )}
                  </p>
                </div>
              ) : provider !== "ollama" ? (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[10px] text-sam-ink-muted leading-relaxed">
                    Modo manual: o chat usará <strong className="text-sam-ink-primary">somente {selectedProviderMeta.shortLabel}</strong> (sem trocar automaticamente para outro provedor em caso de erro).
                  </p>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-sam-ink-muted">
                    <span>
                      Chave própria ({currentMasked ? `ativa: ${currentMasked}` : "opcional"})
                    </span>
                    {selectedProviderMeta.keyUrl && (
                      <a
                        href={selectedProviderMeta.keyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-[10px] text-sam-accent hover:underline shrink-0"
                      >
                        <span>{selectedProviderMeta.keyLinkLabel}</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </div>
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={
                      currentMasked
                        ? "Deixe vazio para manter a chave ativa..."
                        : provider === "cloudflare"
                          ? "Cole no formato ACCOUNT_ID:TOKEN..."
                          : "Cole sua chave aqui..."
                    }
                    className="w-full rounded-xl bg-sam-elevated border border-sam-border px-3 py-2 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                  />
                </div>
              ) : (
              <div className="space-y-1.5 pt-1">
                <label className="text-[11px] text-sam-ink-muted block">
                  Endereço do Ollama no PC
                </label>
                <input
                  type="text"
                  value={ollamaUrl}
                  onChange={(e) => setOllamaUrl(e.target.value)}
                  placeholder="http://localhost:11434/v1"
                  className="w-full rounded-xl bg-sam-elevated border border-sam-border px-3 py-2 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                />
              </div>
            )}

            {provider !== "auto" && (
              <div className="space-y-1">
                <label className="text-[11px] text-sam-ink-muted block">
                  Modelo (deixe vazio para o padrão recomendado)
                </label>
                <input
                  type="text"
                  value={chatModel}
                  onChange={(e) => setChatModel(e.target.value)}
                  placeholder={selectedProviderMeta.defaultModel}
                  className="w-full rounded-xl bg-sam-elevated border border-sam-border px-3 py-2 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                />
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => saveProviderSettings()}
                disabled={saving}
                className="flex-1 py-2 px-3 rounded-xl bg-sam-accent text-sam-accent-fg font-medium hover:opacity-90 flex items-center justify-center gap-1.5"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                Usar {selectedProviderMeta.shortLabel}
              </button>
              <button
                type="button"
                onClick={testConnection}
                disabled={testing}
                className="py-2 px-3 rounded-xl bg-sam-subtle text-sam-ink-primary hover:bg-sam-border/70 flex items-center gap-1"
              >
                {testing && <Loader2 className="w-3 h-3 animate-spin" />}
                {provider === "auto" ? "Testar todas" : "Testar"}
              </button>
            </div>

            {statusMsg && (
              <div className="text-[11px] px-3 py-2 rounded-xl bg-sam-elevated border border-sam-border text-sam-ink-secondary space-y-2">
                <div className="font-medium text-sam-ink-primary">{statusMsg}</div>
                {testResults.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-sam-border/70">
                    {testResults.map((r) => (
                      <div
                        key={`${r.provider}_${r.modelId}`}
                        className="flex items-start justify-between gap-2 text-[10px]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-medium text-sam-ink-primary">
                            <span
                              className={cn(
                                "w-1.5 h-1.5 rounded-full shrink-0",
                                r.ok ? "bg-emerald-500" : "bg-rose-500"
                              )}
                            />
                            <span className="truncate">{r.label}</span>
                          </div>
                          {!r.ok && (
                            <div className="text-sam-ink-muted break-words pl-3 mt-0.5">
                              {r.detail}
                            </div>
                          )}
                        </div>
                        <span className="shrink-0 text-sam-ink-muted">
                          {r.ok ? `${r.latencyMs}ms` : "Erro"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          );
        })()}

        {/* ================================================================= */}
        {/* SUB-MENU 2: IA OFFLINE NO APARELHO (LEVE / PADRÃO / AVANÇADA)     */}
        {/* ================================================================= */}
        {view === "LOCAL" && (
          <div className="space-y-3">
            <p className="text-[11px] text-sam-ink-muted leading-relaxed">
              Roda 100% no seu aparelho sem internet. Baixa uma única vez e fica salva no cache.
            </p>

            {!browserLlm.hasWebGpu ? (
              <div className="p-3 rounded-xl bg-sam-elevated border border-sam-border space-y-2 text-[11px] text-sam-ink-secondary">
                <div className="font-medium text-sam-ink-primary">
                  WebGPU indisponível neste navegador
                </div>
                <p className="text-[10px] text-sam-ink-muted">
                  Este navegador não suporta IA local. Use o modo Nuvem (Groq gratuita) para respostas rápidas sem ocupar espaço.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    samBrowserLlm.setPrefs({ preferLocalEngine: false });
                    setView("HOME");
                  }}
                  className="px-3 py-1.5 rounded-lg bg-sam-accent text-sam-accent-fg font-medium"
                >
                  Voltar para Modo Nuvem
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  {(["light", "standard", "advanced"] as BrowserLlmTier[]).map(
                    (tierId) => {
                      const meta = BROWSER_LLM_TIERS[tierId];
                      const isSelected = browserLlm.prefs.selectedTier === tierId;
                      const isLoaded =
                        browserLlm.loadedTier === tierId &&
                        browserLlm.status === "ready";
                      const isCached = browserLlm.cachedTiers[tierId];

                      return (
                        <button
                          key={tierId}
                          type="button"
                          onClick={() =>
                            samBrowserLlm.setPrefs({ selectedTier: tierId })
                          }
                          className={cn(
                            "w-full text-left p-2.5 rounded-xl border transition-colors space-y-1",
                            isSelected
                              ? "border-sam-accent bg-sam-accent-soft/35 text-sam-ink-primary"
                              : "border-sam-border bg-sam-elevated text-sam-ink-secondary hover:border-sam-accent/40"
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-xs text-sam-ink-primary">
                              {meta.label}
                            </span>
                            <span className="text-[10px] text-sam-ink-muted shrink-0">
                              {meta.sizeLabel}
                            </span>
                          </div>
                          <div className="text-[10px] text-sam-ink-muted leading-snug">
                            {meta.description}
                          </div>
                          <div className="flex items-center flex-wrap gap-1 pt-0.5">
                            {isLoaded && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-sam-accent text-sam-accent-fg font-medium">
                                Carregada agora
                              </span>
                            )}
                            {!isLoaded && isCached && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-sam-accent-soft text-sam-accent font-medium">
                                Já baixada
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    }
                  )}
                </div>

                {browserLlm.status === "downloading" && (
                  <div className="p-2.5 rounded-xl bg-sam-elevated border border-sam-border space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] text-sam-ink-secondary">
                      <span className="truncate">{browserLlm.progressText}</span>
                      <span className="font-semibold shrink-0 ml-2">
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
                  </div>
                )}

                {browserLlm.status === "error" && browserLlm.errorMessage && (
                  <div className="p-2.5 rounded-xl bg-sam-elevated border border-sam-accent/40 text-[10px] text-sam-ink-secondary space-y-1.5">
                    <p>{browserLlm.errorMessage}</p>
                    {browserLlm.prefs.selectedTier !== "light" && (
                      <button
                        type="button"
                        onClick={() => samBrowserLlm.loadTier("light")}
                        className="px-2.5 py-1 rounded-lg bg-sam-accent text-sam-accent-fg font-medium"
                      >
                        Usar Leve (Gemma 3 1B)
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  {browserLlm.status === "downloading" ? (
                    <button
                      type="button"
                      onClick={() => samBrowserLlm.cancelOrUnload()}
                      className="flex-1 py-2 px-3 rounded-xl bg-sam-subtle text-sam-ink-primary font-medium"
                    >
                      Cancelar download
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        samBrowserLlm.setPrefs({ preferLocalEngine: true });
                        samBrowserLlm.loadTier(browserLlm.prefs.selectedTier);
                      }}
                      className="flex-1 py-2 px-3 rounded-xl bg-sam-accent text-sam-accent-fg font-medium hover:opacity-90 flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {browserLlm.cachedTiers[browserLlm.prefs.selectedTier]
                        ? `Ativar ${BROWSER_LLM_TIERS[browserLlm.prefs.selectedTier].modelName}`
                        : `Baixar (${BROWSER_LLM_TIERS[browserLlm.prefs.selectedTier].sizeLabel})`}
                    </button>
                  )}

                  {(browserLlm.cachedTiers.light ||
                    browserLlm.cachedTiers.standard ||
                    browserLlm.cachedTiers.advanced ||
                    browserLlm.status === "ready" ||
                    localEmbed.enabled) && (
                    <button
                      type="button"
                      onClick={handleClearLocalCache}
                      disabled={clearingCache}
                      title="Apagar modelos do aparelho para liberar espaço"
                      className="py-2 px-3 rounded-xl bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary flex items-center gap-1"
                    >
                      {clearingCache ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <HardDrive className="w-3.5 h-3.5" />
                      )}
                      <span>Limpar</span>
                    </button>
                  )}
                </div>

                {/* Otimizações da IA Local: Economia de GPU + Busca Semântica Offline */}
                <div className="pt-2 border-t border-sam-border space-y-2">
                  <div className="text-[11px] font-medium text-sam-ink-primary">
                    Otimizações de desempenho
                  </div>

                  {/* Auto-Unload GPU após 5 min sem uso */}
                  <div className="p-2.5 rounded-xl bg-sam-elevated border border-sam-border flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-xs text-sam-ink-primary">
                        Liberar GPU após 5 min sem uso
                      </div>
                      <div className="text-[10px] text-sam-ink-muted leading-snug">
                        Economiza bateria e deixa o Canvas mais fluido; recarrega do cache em ~1–2s.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={browserLlm.prefs.autoUnloadIdle}
                      onChange={(e) =>
                        samBrowserLlm.setPrefs({ autoUnloadIdle: e.target.checked })
                      }
                      className="accent-sam-accent w-4 h-4 shrink-0"
                    />
                  </div>

                  {/* Busca Semântica Offline PT-BR (Embeddings na CPU/Web Worker) */}
                  <div className="p-2.5 rounded-xl bg-sam-elevated border border-sam-border space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-xs text-sam-ink-primary flex items-center gap-1.5">
                          <span>Busca Semântica Offline</span>
                          {localEmbed.status === "ready" && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-sam-accent text-sam-accent-fg font-medium">
                              Ativa
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-sam-ink-muted leading-snug">
                          Encontra notas pelo significado em PT-BR mesmo com palavras diferentes (~115 MB, roda na CPU sem usar GPU).
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={localEmbed.enabled}
                        disabled={localEmbed.status === "downloading"}
                        onChange={(e) => {
                          if (e.target.checked) {
                            samLocalEmbeddings.enableAndLoad();
                          } else {
                            samLocalEmbeddings.disable();
                          }
                        }}
                        className="accent-sam-accent w-4 h-4 shrink-0"
                      />
                    </div>

                    {localEmbed.status === "downloading" && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-sam-ink-secondary">
                          <span className="truncate">{localEmbed.progressText}</span>
                          <span className="font-semibold shrink-0 ml-2">
                            {Math.round(localEmbed.progress * 100)}%
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-sam-subtle overflow-hidden">
                          <div
                            className="h-full bg-sam-accent transition-all duration-300"
                            style={{
                              width: `${Math.max(4, Math.round(localEmbed.progress * 100))}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {localEmbed.status === "error" && localEmbed.errorMessage && (
                      <div className="text-[10px] text-sam-ink-secondary">
                        {localEmbed.errorMessage}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SUB-MENU 3: ESTILO DAS RESPOSTAS E VOZ                            */}
        {/* ================================================================= */}
        {view === "BEHAVIOR" && (
          <div className="space-y-2.5">
            <div className="p-3 rounded-xl bg-sam-elevated border border-sam-border flex items-center justify-between gap-2">
              <div>
                <div className="font-medium text-xs text-sam-ink-primary">
                  Tamanho das respostas
                </div>
                <div className="text-[10px] text-sam-ink-muted">
                  Direto ao ponto ou mais detalhado
                </div>
              </div>
              <div className="flex items-center gap-1 bg-sam-surface p-0.5 rounded-lg border border-sam-border">
                {(["SHORT", "DETAILED"] as const).map((len) => (
                  <button
                    key={len}
                    type="button"
                    onClick={() => updatePref({ answerLength: len })}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[11px] transition-colors",
                      config.preferences.answerLength === len
                        ? "bg-sam-accent text-sam-accent-fg font-medium"
                        : "text-sam-ink-muted"
                    )}
                  >
                    {len === "SHORT" ? "Curta" : "Detalhada"}
                  </button>
                ))}
              </div>
            </div>

            <label className="p-3 rounded-xl bg-sam-elevated border border-sam-border flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-sam-ink-muted shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-xs text-sam-ink-primary">
                    Modo &ldquo;Só ler&rdquo;
                  </div>
                  <div className="text-[10px] text-sam-ink-muted">
                    A IA apenas responde, sem propor criar ou alterar notas
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.preferences.readOnly}
                onChange={(e) => updatePref({ readOnly: e.target.checked })}
                className="accent-sam-accent w-4 h-4 shrink-0"
              />
            </label>

            <label className="p-3 rounded-xl bg-sam-elevated border border-sam-border flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-start gap-2">
                <Volume2 className="w-4 h-4 text-sam-ink-muted shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-xs text-sam-ink-primary">
                    Ler respostas em voz alta
                  </div>
                  <div className="text-[10px] text-sam-ink-muted">
                    Fala a resposta automaticamente ao concluir
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.preferences.voiceReply}
                onChange={(e) => updatePref({ voiceReply: e.target.checked })}
                className="accent-sam-accent w-4 h-4 shrink-0"
              />
            </label>
          </div>
        )}

        {/* ================================================================= */}
        {/* SUB-MENU 4: PRIVACIDADE DOS COFRES E MEMÓRIAS                     */}
        {/* ================================================================= */}
        {view === "PRIVACY" && (
          <div className="space-y-4">
            <section className="space-y-2">
              <div className="font-medium text-xs text-sam-ink-primary flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-sam-accent" />
                Cofres protegidos
              </div>
              <p className="text-[10px] text-sam-ink-muted">
                Marque os cofres que você quer manter fora do alcance da IA:
              </p>
              <div className="space-y-1.5">
                {vaults.map((v) => {
                  const blocked = config.preferences.blockedVaultIds.includes(v.id);
                  return (
                    <label
                      key={v.id}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-sam-elevated border border-sam-border cursor-pointer"
                    >
                      <span className="flex items-center gap-2 text-xs text-sam-ink-primary truncate">
                        <SamVaultIcon
                          icon={v.icon}
                          className="w-3.5 h-3.5 text-sam-ink-muted shrink-0"
                        />
                        <span className="truncate">{v.name}</span>
                      </span>
                      <span className="flex items-center gap-2 text-[10px] shrink-0">
                        <span
                          className={
                            blocked
                              ? "text-sam-accent font-medium"
                              : "text-sam-ink-muted"
                          }
                        >
                          {blocked ? "Privado" : "Liberado"}
                        </span>
                        <input
                          type="checkbox"
                          checked={blocked}
                          onChange={() => toggleVaultPrivacy(v.id)}
                          className="accent-sam-accent w-4 h-4"
                        />
                      </span>
                    </label>
                  );
                })}
              </div>
            </section>

            <section className="space-y-2 border-t border-sam-border pt-3">
              <div className="font-medium text-xs text-sam-ink-primary flex items-center gap-1.5">
                <Brain className="w-3.5 h-3.5 text-sam-accent" />
                Memórias do Assistente
              </div>
              <p className="text-[10px] text-sam-ink-muted">
                Preferências que o SAM sempre lembra sobre você:
              </p>

              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newMemory}
                  onChange={(e) => setNewMemory(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addMemory()}
                  placeholder='Ex: "Prefira respostas em tópicos curtos"'
                  className="flex-1 rounded-xl bg-sam-elevated border border-sam-border px-3 py-2 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                />
                <button
                  type="button"
                  onClick={addMemory}
                  className="p-2 rounded-xl bg-sam-accent text-sam-accent-fg hover:opacity-90"
                  title="Adicionar memória"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {config.memories.length === 0 ? (
                <div className="text-[11px] text-sam-ink-muted italic px-1">
                  Nenhuma memória salva ainda.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {config.memories.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sam-elevated border border-sam-border"
                    >
                      <span className="text-xs text-sam-ink-primary">{m.text}</span>
                      <button
                        type="button"
                        onClick={() => removeMemory(m.id)}
                        className="p-1 rounded-lg hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-accent shrink-0"
                        title="Apagar memória"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function MenuRow({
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
      className="w-full px-3 py-2.5 flex items-center gap-3 hover:bg-sam-subtle/70 active:bg-sam-subtle transition-colors text-left"
    >
      <span className="text-sam-ink-secondary shrink-0">{icon}</span>
      <div className="flex-1 min-w-0">
        <div className="font-medium text-xs text-sam-ink-primary truncate">
          {title}
        </div>
        <div className="text-[10px] text-sam-ink-muted truncate mt-0.5">
          {subtitle}
        </div>
      </div>
      <ChevronRight className="w-4 h-4 text-sam-ink-faint shrink-0" />
    </button>
  );
}
