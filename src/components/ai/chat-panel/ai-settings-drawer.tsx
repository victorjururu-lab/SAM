"use client";

import React, { useState } from "react";
import {
  Brain,
  Check,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type { SamVaultMeta } from "@/types/workspace";
import { cn } from "@/lib/utils/cn";
import { samFetch } from "@/lib/firebase/client";
import { SamVaultIcon } from "@/components/brand/sam-item-icon";
import {
  BROWSER_LLM_TIERS,
  samBrowserLlm,
  useBrowserLlmState,
  type BrowserLlmTier,
} from "@/lib/ai/browser-llm";

export interface ClientAiConfigState {
  configured: boolean;
  provider: "groq" | "google" | "openai" | "anthropic" | "ollama";
  chatModel: string;
  fastModel: string;
  ollamaBaseUrl: string;
  serverDefaultActive?: boolean;
  maskedKeys: {
    groq: string | null;
    google: string | null;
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

const PROVIDERS: Array<{
  id: ClientAiConfigState["provider"];
  label: string;
  hint: string;
}> = [
  { id: "groq", label: "Groq (Llama 3.3 70B)", hint: "Ultra-rápida e gratuita sem cartão" },
  { id: "google", label: "Google Gemini", hint: "Rápido e lê fotos/PDFs" },
  { id: "openai", label: "ChatGPT (OpenAI)", hint: "Ótimo para redação e tarefas" },
  { id: "anthropic", label: "Claude", hint: "Excelente para textos longos" },
  { id: "ollama", label: "Local (Ollama)", hint: "100% no seu PC, sem internet" },
];

export function AiSettingsDrawer({
  config,
  vaults,
  onUpdated,
  onRefresh,
  onClose,
}: AiSettingsDrawerProps) {
  const [provider, setProvider] = useState(config.provider);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [chatModel, setChatModel] = useState(config.chatModel);
  const [ollamaUrl, setOllamaUrl] = useState(config.ollamaBaseUrl);
  const [newMemory, setNewMemory] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const browserLlm = useBrowserLlmState();

  const handleClearLocalCache = async () => {
    setClearingCache(true);
    await samBrowserLlm.clearCachedModels();
    setClearingCache(false);
  };

  const saveProviderSettings = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await samFetch("/api/ai/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          apiKey: apiKeyInput.trim() || undefined,
          chatModel,
          ollamaBaseUrl: ollamaUrl,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setApiKeyInput("");
        onUpdated({
          configured: data.configured,
          provider: data.provider,
          maskedKeys: data.maskedKeys,
        });
        await onRefresh();
        setStatusMsg("Configuração salva no Disco X:!");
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
    try {
      const res = await samFetch("/api/ai/config", { method: "POST" });
      const data = (await res.json()) as { ok: boolean; message: string };
      setStatusMsg(data.message);
    } catch {
      setStatusMsg("Erro ao testar conexão.");
    } finally {
      setTesting(false);
    }
  };

  const updatePref = async (
    patch: Partial<ClientAiConfigState["preferences"]>
  ) => {
    const nextPrefs = { ...config.preferences, ...patch };
    onUpdated({ preferences: nextPrefs });
    await samFetch("/api/ai/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preferences: nextPrefs }),
    });
  };

  const toggleVaultPrivacy = async (vaultId: string) => {
    const res = await samFetch("/api/ai/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toggleBlockedVaultId: vaultId }),
    });
    const data = await res.json();
    if (data.ok) onUpdated({ preferences: data.preferences });
  };

  const addMemory = async () => {
    if (!newMemory.trim()) return;
    const res = await samFetch("/api/ai/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ addMemory: newMemory.trim() }),
    });
    const data = await res.json();
    if (data.ok) {
      setNewMemory("");
      onUpdated({ memories: data.memories });
    }
  };

  const removeMemory = async (id: string) => {
    const res = await samFetch("/api/ai/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ removeMemoryId: id }),
    });
    const data = await res.json();
    if (data.ok) onUpdated({ memories: data.memories });
  };

  const currentMasked =
    provider === "ollama" ? null : config.maskedKeys[provider];

  return (
    <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4 bg-sam-surface text-xs">
      <div className="flex items-center justify-between border-b border-sam-border pb-2">
        <span className="font-semibold text-sam-ink-primary flex items-center gap-1.5">
          <KeyRound className="w-3.5 h-3.5 text-sam-ai" />
          Configurações do Assistente
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted"
          title="Voltar para o chat"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 0. IA Local no Dispositivo (Padrão Gratuito · 0 custo · PC e Celular) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-sam-ink-primary flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-sam-accent" />
            IA Local no seu aparelho (Gratuita)
          </span>
          {browserLlm.status === "ready" && browserLlm.loadedTier && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sam-accent-soft text-sam-accent font-medium">
              Ativa ({BROWSER_LLM_TIERS[browserLlm.loadedTier].modelName})
            </span>
          )}
        </div>

        <p className="text-[10px] text-sam-ink-muted leading-relaxed">
          Roda 100% no seu computador ou celular, sem assinatura e sem enviar notas para fora. Baixa uma única vez e fica salva no aparelho.
        </p>

        {!browserLlm.hasWebGpu ? (
          <div className="p-2.5 rounded-lg bg-sam-elevated border border-sam-border text-[11px] text-sam-ink-secondary space-y-1">
            <div className="font-medium text-sam-ink-primary">
              Navegador sem aceleração WebGPU
            </div>
            <p className="text-[10px] text-sam-ink-muted">
              Este navegador/aparelho ainda não suporta IA local via GPU. Você pode conectar abaixo uma chave gratuita do Google Gemini (0 MB no aparelho).
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-1.5">
              {(["light", "standard", "advanced"] as BrowserLlmTier[]).map((tierId) => {
                const meta = BROWSER_LLM_TIERS[tierId];
                const isSelected = browserLlm.prefs.selectedTier === tierId;
                const isLoaded = browserLlm.loadedTier === tierId && browserLlm.status === "ready";
                const isCached = browserLlm.cachedTiers[tierId];
                const recommendedHere =
                  (browserLlm.isMobile && tierId === "light") ||
                  (!browserLlm.isMobile && tierId === "standard");

                return (
                  <button
                    key={tierId}
                    type="button"
                    onClick={() => samBrowserLlm.setPrefs({ selectedTier: tierId })}
                    className={cn(
                      "text-left p-2.5 rounded-lg border transition-colors space-y-1",
                      isSelected
                        ? "border-sam-accent bg-sam-accent-soft/35 text-sam-ink-primary"
                        : "border-sam-border bg-sam-elevated text-sam-ink-secondary hover:border-sam-accent/40"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[11px] text-sam-ink-primary">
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
                      {recommendedHere && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-sam-subtle text-sam-ink-secondary font-medium">
                          Recomendada para este aparelho
                        </span>
                      )}
                      {isLoaded && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-sam-accent text-sam-accent-fg font-medium">
                          Em uso agora
                        </span>
                      )}
                      {!isLoaded && isCached && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-sam-accent-soft text-sam-accent font-medium">
                          Já baixada no aparelho
                        </span>
                      )}
                    </div>
                    {browserLlm.isMobile && meta.mobileWarning && isSelected && (
                      <div className="text-[10px] text-sam-accent pt-0.5">
                        {meta.mobileWarning}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {browserLlm.status === "downloading" && (
              <div className="p-2.5 rounded-lg bg-sam-elevated border border-sam-border space-y-1.5">
                <div className="flex items-center justify-between text-[10px] text-sam-ink-secondary">
                  <span className="truncate">{browserLlm.progressText}</span>
                  <span className="font-semibold shrink-0 ml-2">
                    {Math.round(browserLlm.progress * 100)}%
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-sam-subtle overflow-hidden">
                  <div
                    className="h-full bg-sam-accent transition-all duration-300"
                    style={{ width: `${Math.max(4, Math.round(browserLlm.progress * 100))}%` }}
                  />
                </div>
              </div>
            )}

            {browserLlm.status === "error" && browserLlm.errorMessage && (
              <div className="p-2 rounded-lg bg-sam-elevated border border-sam-accent/40 text-[10px] text-sam-ink-secondary space-y-1.5">
                <p>{browserLlm.errorMessage}</p>
                {browserLlm.prefs.selectedTier !== "light" && (
                  <div className="flex flex-wrap gap-1.5">
                    {browserLlm.prefs.selectedTier === "advanced" && (
                      <button
                        type="button"
                        onClick={() => samBrowserLlm.loadTier("standard")}
                        className="px-2 py-1 rounded bg-sam-subtle text-sam-ink-primary text-[10px] font-medium"
                      >
                        Usar Padrão (Qwen 2.5 3B)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => samBrowserLlm.loadTier("light")}
                      className="px-2 py-1 rounded bg-sam-accent text-sam-accent-fg text-[10px] font-medium"
                    >
                      Usar Leve (Gemma 3 1B)
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              {browserLlm.status === "downloading" ? (
                <button
                  type="button"
                  onClick={() => samBrowserLlm.cancelOrUnload()}
                  className="flex-1 py-1.5 px-3 rounded-lg bg-sam-subtle text-sam-ink-primary hover:bg-sam-border/70 font-medium text-[11px]"
                >
                  Cancelar download
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => samBrowserLlm.loadTier(browserLlm.prefs.selectedTier)}
                  className="flex-1 py-1.5 px-3 rounded-lg bg-sam-accent text-sam-accent-fg font-medium hover:opacity-90 flex items-center justify-center gap-1.5 text-[11px]"
                >
                  <Download className="w-3.5 h-3.5" />
                  {browserLlm.loadedTier === browserLlm.prefs.selectedTier &&
                  browserLlm.status === "ready"
                    ? "Recarregar IA Local"
                    : browserLlm.cachedTiers[browserLlm.prefs.selectedTier]
                      ? `Carregar ${BROWSER_LLM_TIERS[browserLlm.prefs.selectedTier].modelName}`
                      : `Baixar e ativar (${BROWSER_LLM_TIERS[browserLlm.prefs.selectedTier].sizeLabel})`}
                </button>
              )}

              {(browserLlm.cachedTiers.light ||
                browserLlm.cachedTiers.standard ||
                browserLlm.cachedTiers.advanced ||
                browserLlm.status === "ready") && (
                <button
                  type="button"
                  onClick={handleClearLocalCache}
                  disabled={clearingCache}
                  title="Apagar modelos baixados do cache para liberar espaço"
                  className="py-1.5 px-2.5 rounded-lg bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary flex items-center gap-1 text-[11px]"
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

            {config.configured && (
              <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-sam-elevated border border-sam-border cursor-pointer">
                <div>
                  <div className="font-medium text-[11px] text-sam-ink-primary">
                    Preferir IA Local no aparelho
                  </div>
                  <div className="text-[10px] text-sam-ink-muted">
                    Desmarque para usar sua chave da nuvem salva abaixo
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={browserLlm.prefs.preferLocalEngine}
                  onChange={(e) =>
                    samBrowserLlm.setPrefs({ preferLocalEngine: e.target.checked })
                  }
                  className="accent-sam-accent"
                />
              </label>
            )}
          </div>
        )}
      </section>

      {/* 1. Provedor de IA na Nuvem (Chave Própria Opcional) */}
      <section className="space-y-2 border-t border-sam-border pt-3">
        <div className="font-medium text-sam-ink-primary flex items-center justify-between gap-2">
          <span>Chave própria na nuvem (Opcional · Turbinado)</span>
        </div>
        <p className="text-[10px] text-sam-ink-muted">
          0 MB no aparelho, respostas ainda mais avançadas e leitura de fotos/PDFs.
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {PROVIDERS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setProvider(p.id)}
              className={cn(
                "text-left p-2 rounded-lg border transition-colors",
                provider === p.id
                  ? "border-sam-ai bg-sam-ai-soft/40 text-sam-ink-primary"
                  : "border-sam-border bg-sam-elevated text-sam-ink-secondary hover:border-sam-ai/40"
              )}
            >
              <div className="font-medium text-[11px]">{p.label}</div>
              <div className="text-[10px] text-sam-ink-muted mt-0.5">{p.hint}</div>
            </button>
          ))}
        </div>

        {provider !== "ollama" ? (
          <div className="space-y-1.5">
            <label className="text-[11px] text-sam-ink-muted flex items-center justify-between gap-2">
              <span>
                Chave de acesso ({currentMasked ? `salva: ${currentMasked}` : "opcional"})
              </span>
              {provider === "groq" && (
                <a
                  href="https://console.groq.com/keys"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-[10px] text-sam-accent hover:underline shrink-0"
                >
                  <span>Gerar chave gratuita (sem cartão)</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              )}
              {provider === "google" && (
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-[10px] text-sam-accent hover:underline shrink-0"
                >
                  <span>Gerar chave gratuita</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              )}
            </label>
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder={
                currentMasked
                  ? "Cole aqui apenas se quiser trocar a chave..."
                  : "Cole sua chave aqui..."
              }
              className="w-full rounded-lg bg-sam-elevated border border-sam-border px-2.5 py-1.5 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-ai"
            />
          </div>
        ) : (
          <div className="space-y-1.5">
            <label className="text-[11px] text-sam-ink-muted block">
              Endereço do Ollama no seu computador
            </label>
            <input
              type="text"
              value={ollamaUrl}
              onChange={(e) => setOllamaUrl(e.target.value)}
              placeholder="http://localhost:11434/v1"
              className="w-full rounded-lg bg-sam-elevated border border-sam-border px-2.5 py-1.5 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-ai"
            />
          </div>
        )}

        <div className="space-y-1">
          <label className="text-[11px] text-sam-ink-muted block">
            Modelo (deixe vazio para o padrão recomendado)
          </label>
          <input
            type="text"
            value={chatModel}
            onChange={(e) => setChatModel(e.target.value)}
            placeholder={
              provider === "groq"
                ? "llama-3.3-70b-versatile"
                : provider === "google"
                  ? "gemini-3.5-flash-lite"
                  : provider === "openai"
                    ? "gpt-4o"
                    : provider === "anthropic"
                      ? "claude-3-7-sonnet-latest"
                      : "llama3.1"
            }
            className="w-full rounded-lg bg-sam-elevated border border-sam-border px-2.5 py-1.5 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-ai"
          />
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={saveProviderSettings}
            disabled={saving}
            className="flex-1 py-1.5 px-3 rounded-lg bg-sam-ai text-white font-medium hover:opacity-90 flex items-center justify-center gap-1.5"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            Salvar
          </button>
          <button
            type="button"
            onClick={testConnection}
            disabled={testing}
            className="py-1.5 px-3 rounded-lg bg-sam-subtle text-sam-ink-primary hover:bg-sam-border/70 flex items-center gap-1"
          >
            {testing && <Loader2 className="w-3 h-3 animate-spin" />}
            Testar
          </button>
        </div>

        {statusMsg && (
          <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-sam-elevated border border-sam-border text-sam-ink-secondary">
            {statusMsg}
          </div>
        )}
      </section>

      {/* 2. Comportamento e Segurança */}
      <section className="space-y-2 border-t border-sam-border pt-3">
        <div className="font-medium text-sam-ink-primary flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-sam-ai" />
          Preferências de conversa
        </div>

        <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-sam-elevated border border-sam-border cursor-pointer">
          <div>
            <div className="font-medium text-[11px] text-sam-ink-primary">
              Modo &ldquo;Só ler&rdquo;
            </div>
            <div className="text-[10px] text-sam-ink-muted">
              Consulta suas notas, mas nunca cria ou altera nada
            </div>
          </div>
          <input
            type="checkbox"
            checked={config.preferences.readOnly}
            onChange={(e) => updatePref({ readOnly: e.target.checked })}
            className="accent-sam-ai"
          />
        </label>

        <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-sam-elevated border border-sam-border">
          <div>
            <div className="font-medium text-[11px] text-sam-ink-primary">
              Tamanho das respostas
            </div>
            <div className="text-[10px] text-sam-ink-muted">
              Curtas por padrão ou mais detalhadas
            </div>
          </div>
          <div className="flex items-center gap-1 bg-sam-surface p-0.5 rounded-md border border-sam-border">
            {(["SHORT", "DETAILED"] as const).map((len) => (
              <button
                key={len}
                type="button"
                onClick={() => updatePref({ answerLength: len })}
                className={cn(
                  "px-2 py-0.5 rounded text-[10px] transition-colors",
                  config.preferences.answerLength === len
                    ? "bg-sam-ai text-white font-medium"
                    : "text-sam-ink-muted"
                )}
              >
                {len === "SHORT" ? "Curta" : "Detalhada"}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-sam-elevated border border-sam-border cursor-pointer">
          <div className="flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-sam-ink-muted" />
            <div>
              <div className="font-medium text-[11px] text-sam-ink-primary">
                Ler respostas em voz alta
              </div>
              <div className="text-[10px] text-sam-ink-muted">
                Ótimo para conversar sem olhar para a tela
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={config.preferences.voiceReply}
            onChange={(e) => updatePref({ voiceReply: e.target.checked })}
            className="accent-sam-ai"
          />
        </label>
      </section>

      {/* 3. Privacidade por Cofre */}
      <section className="space-y-2 border-t border-sam-border pt-3">
        <div className="font-medium text-sam-ink-primary flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-sam-ai" />
          Privacidade dos Cofres
        </div>
        <p className="text-[10px] text-sam-ink-muted">
          Marque os cofres que você quer manter totalmente fora do alcance da IA:
        </p>
        <div className="space-y-1">
          {vaults.map((v) => {
            const blocked = config.preferences.blockedVaultIds.includes(v.id);
            return (
              <label
                key={v.id}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-sam-elevated border border-sam-border cursor-pointer"
              >
                <span className="flex items-center gap-1.5 text-[11px] text-sam-ink-primary truncate">
                  <SamVaultIcon
                    icon={v.icon}
                    className="w-3.5 h-3.5 text-sam-ink-muted shrink-0"
                  />
                  <span className="truncate">{v.name}</span>
                </span>
                <span className="flex items-center gap-1.5 text-[10px]">
                  <span className={blocked ? "text-amber-600 dark:text-amber-400 font-medium" : "text-sam-ink-muted"}>
                    {blocked ? "Privado (bloqueado)" : "IA pode ler"}
                  </span>
                  <input
                    type="checkbox"
                    checked={blocked}
                    onChange={() => toggleVaultPrivacy(v.id)}
                    className="accent-amber-500"
                  />
                </span>
              </label>
            );
          })}
        </div>
      </section>

      {/* 4. Memória de Preferências */}
      <section className="space-y-2 border-t border-sam-border pt-3 pb-4">
        <div className="font-medium text-sam-ink-primary flex items-center gap-1.5">
          <Brain className="w-3.5 h-3.5 text-sam-ai" />
          Memórias do Assistente
        </div>
        <p className="text-[10px] text-sam-ink-muted">
          Coisas que o SAM lembra sobre como você prefere conversar (você pode apagar a qualquer hora):
        </p>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={newMemory}
            onChange={(e) => setNewMemory(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addMemory()}
            placeholder='Ex: "Me chame de Paulo" ou "Use listas curtas"'
            className="flex-1 rounded-lg bg-sam-elevated border border-sam-border px-2.5 py-1.5 text-[11px] text-sam-ink-primary focus:outline-none focus:border-sam-ai"
          />
          <button
            type="button"
            onClick={addMemory}
            className="p-1.5 rounded-lg bg-sam-ai text-white hover:opacity-90"
            title="Adicionar memória"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {config.memories.length === 0 ? (
          <div className="text-[11px] text-sam-ink-muted italic px-1">
            Nenhuma memória salva ainda.
          </div>
        ) : (
          <div className="space-y-1">
            {config.memories.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-sam-elevated border border-sam-border"
              >
                <span className="text-[11px] text-sam-ink-primary">{m.text}</span>
                <button
                  type="button"
                  onClick={() => removeMemory(m.id)}
                  className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-red-500 shrink-0"
                  title="Apagar memória"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
