import fs from "node:fs";
import path from "node:path";
import {
  getAdminFirestore,
  isFirebaseServerEnabled,
} from "@/lib/firebase/admin";

/**
 * Configuração do Assistente de IA do SAM (somente servidor).
 * - Modo Local: gravada em `X:/sam/.data/ai-config.json` (nunca no Disco C:).
 * - Modo Nuvem (Firebase): gravada por usuário em `users/{uid}/sam/aiConfig` no Firestore.
 */
export type SamAiProvider =
  | "auto"
  | "groq"
  | "nvidia"
  | "google"
  | "mistral"
  | "openrouter"
  | "cloudflare"
  | "cohere"
  | "openai"
  | "anthropic"
  | "ollama";

export type SamCloudKeyProvider = Exclude<SamAiProvider, "auto" | "ollama">;

export interface SamAiMemoryItem {
  id: string;
  text: string;
  createdAt: string;
}

export interface SamAiPreferences {
  /** Modo "só ler": a IA consulta as notas mas nunca propõe alterações */
  readOnly: boolean;
  /** Tamanho padrão das respostas */
  answerLength: "SHORT" | "DETAILED";
  /** Ler as respostas em voz alta automaticamente */
  voiceReply: boolean;
  /** Cofres que a IA NÃO pode ler (privacidade) */
  blockedVaultIds: string[];
}

export interface SamAiConfigFile {
  provider?: SamAiProvider;
  keys?: Partial<Record<SamCloudKeyProvider, string>>;
  chatModel?: string;
  fastModel?: string;
  embeddingModel?: string;
  ollamaBaseUrl?: string;
  memories?: SamAiMemoryItem[];
  preferences?: Partial<SamAiPreferences>;
}

export interface EffectiveAiConfig {
  provider: SamAiProvider;
  apiKey: string | null;
  /** Todas as chaves disponíveis (pessoais do usuário + servidor) para o roteador em cascata */
  availableKeys: Partial<Record<SamCloudKeyProvider, string>>;
  chatModel?: string;
  fastModel?: string;
  embeddingModel?: string;
  ollamaBaseUrl: string;
  preferences: SamAiPreferences;
  memories: SamAiMemoryItem[];
}

const DATA_DIR = process.env.K_SERVICE
  ? "/tmp/sam-data"
  : process.env.SAM_DATA_DIR || "X:/sam/.data";
const CONFIG_FILE = path.join(DATA_DIR, "ai-config.json");

let cache: SamAiConfigFile | null = null;
let cacheMtime = 0;

export const DEFAULT_PREFERENCES: SamAiPreferences = {
  readOnly: false,
  answerLength: "SHORT",
  voiceReply: false,
  blockedVaultIds: [],
};

export function readAiConfigFile(): SamAiConfigFile {
  try {
    const stat = fs.statSync(CONFIG_FILE);
    if (cache && stat.mtimeMs === cacheMtime) return cache;
    const raw = fs.readFileSync(CONFIG_FILE, "utf-8");
    cache = JSON.parse(raw) as SamAiConfigFile;
    cacheMtime = stat.mtimeMs;
    return cache;
  } catch {
    cache = {};
    return cache;
  }
}

export function writeAiConfigFile(next: SamAiConfigFile): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${CONFIG_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf-8");
  fs.renameSync(tmp, CONFIG_FILE);
  cache = next;
  try {
    cacheMtime = fs.statSync(CONFIG_FILE).mtimeMs;
  } catch {
    cacheMtime = 0;
  }
}

export function updateAiConfigFile(
  patch: (current: SamAiConfigFile) => SamAiConfigFile
): SamAiConfigFile {
  const next = patch({ ...readAiConfigFile() });
  writeAiConfigFile(next);
  return next;
}

/** Leitura assíncrona compatível com Firestore (por usuário na nuvem) ou arquivo no Disco X: */
export async function loadUserAiConfigFile(
  uid = "local_user"
): Promise<SamAiConfigFile> {
  if (!isFirebaseServerEnabled()) {
    return readAiConfigFile();
  }
  try {
    const snap = await getAdminFirestore()
      .doc(`users/${uid}/sam/aiConfig`)
      .get();
    if (snap.exists) {
      return (snap.data() as SamAiConfigFile) ?? {};
    }
  } catch {
    // Primeiro acesso
  }
  return {};
}

export async function updateUserAiConfigFile(
  uid = "local_user",
  patch: (current: SamAiConfigFile) => SamAiConfigFile
): Promise<SamAiConfigFile> {
  if (!isFirebaseServerEnabled()) {
    return updateAiConfigFile(patch);
  }
  const cur = await loadUserAiConfigFile(uid);
  const next = patch({ ...cur });
  await getAdminFirestore()
    .doc(`users/${uid}/sam/aiConfig`)
    .set(next, { merge: false });
  return next;
}

export const CASCADE_PROVIDER_ORDER: SamCloudKeyProvider[] = [
  "groq",
  "nvidia",
  "google",
  "mistral",
  "openrouter",
  "cloudflare",
  "cohere",
  "openai",
  "anthropic",
];

export function collectAvailableCloudKeys(
  file: SamAiConfigFile
): Partial<Record<SamCloudKeyProvider, string>> {
  const cfCombined =
    process.env.CLOUDFLARE_AI_KEY ||
    (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN
      ? `${process.env.CLOUDFLARE_ACCOUNT_ID}:${process.env.CLOUDFLARE_API_TOKEN}`
      : undefined);

  const envMap: Record<SamCloudKeyProvider, string | undefined> = {
    groq: process.env.GROQ_API_KEY,
    nvidia: process.env.NVIDIA_API_KEY,
    google: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    mistral: process.env.MISTRAL_API_KEY,
    openrouter: process.env.OPENROUTER_API_KEY,
    cloudflare: cfCombined,
    cohere: process.env.COHERE_API_KEY,
    openai: process.env.OPENAI_API_KEY,
    anthropic: process.env.ANTHROPIC_API_KEY,
  };

  const out: Partial<Record<SamCloudKeyProvider, string>> = {};
  for (const p of CASCADE_PROVIDER_ORDER) {
    const val = (file.keys?.[p] || envMap[p] || "").trim();
    if (val) out[p] = val;
  }
  return out;
}

export function resolveEffectiveAiConfig(file: SamAiConfigFile): EffectiveAiConfig {
  const availableKeys = collectAvailableCloudKeys(file);
  const firstAvailable = CASCADE_PROVIDER_ORDER.find((p) => Boolean(availableKeys[p]));

  const defaultServerProvider: SamAiProvider = firstAvailable
    ? "auto"
    : ((process.env.AI_PROVIDER as SamAiProvider | undefined) ?? "auto");

  let provider = (file.provider ?? defaultServerProvider) as SamAiProvider;
  let apiKey: string | null = null;

  if (provider === "ollama") {
    apiKey = "ollama";
  } else if (provider === "auto") {
    apiKey = firstAvailable ? (availableKeys[firstAvailable] ?? null) : null;
  } else {
    apiKey = availableKeys[provider] ?? null;
    // Se o provedor escolhido não tem chave mas há provedores gratuitos ativos no servidor, ativa cascata automática!
    if (!apiKey && firstAvailable) {
      provider = "auto";
      apiKey = availableKeys[firstAvailable] ?? null;
    }
  }

  return {
    provider,
    apiKey,
    availableKeys,
    chatModel: file.chatModel || process.env.AI_CHAT_MODEL || undefined,
    fastModel: file.fastModel || process.env.AI_FAST_MODEL || undefined,
    embeddingModel:
      file.embeddingModel || process.env.AI_EMBEDDING_MODEL || undefined,
    ollamaBaseUrl:
      file.ollamaBaseUrl ||
      process.env.OLLAMA_BASE_URL ||
      "http://localhost:11434/v1",
    preferences: { ...DEFAULT_PREFERENCES, ...(file.preferences ?? {}) },
    memories: file.memories ?? [],
  };
}

/** Configuração efetiva síncrona (modo local) */
export function getEffectiveAiConfig(): EffectiveAiConfig {
  return resolveEffectiveAiConfig(readAiConfigFile());
}

/** Configuração efetiva por usuário (modo nuvem Firestore ou local) */
export async function getEffectiveAiConfigForUser(
  uid = "local_user"
): Promise<{ raw: SamAiConfigFile; effective: EffectiveAiConfig }> {
  const raw = await loadUserAiConfigFile(uid);
  return { raw, effective: resolveEffectiveAiConfig(raw) };
}

export function hasConfiguredLlm(override?: EffectiveAiConfig): boolean {
  const cfg = override ?? getEffectiveAiConfig();
  return Boolean(cfg.apiKey);
}

export function maskKey(key?: string | null): string | null {
  if (!key) return null;
  if (key.length <= 8) return "••••";
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}
