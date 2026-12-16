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
export type SamAiProvider = "groq" | "google" | "openai" | "anthropic" | "ollama";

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
  keys?: Partial<Record<Exclude<SamAiProvider, "ollama">, string>>;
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

export function resolveEffectiveAiConfig(file: SamAiConfigFile): EffectiveAiConfig {
  const defaultServerProvider: SamAiProvider = process.env.GROQ_API_KEY
    ? "groq"
    : ((process.env.AI_PROVIDER as SamAiProvider | undefined) ?? "groq");

  const getKeyFor = (p: SamAiProvider): string => {
    if (p === "ollama") return "ollama";
    const envKey =
      p === "groq"
        ? process.env.GROQ_API_KEY
        : p === "openai"
          ? process.env.OPENAI_API_KEY
          : p === "anthropic"
            ? process.env.ANTHROPIC_API_KEY
            : process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    const fileKey = file.keys?.[p];
    return (fileKey || envKey || "").trim();
  };

  let provider = (file.provider ?? defaultServerProvider) as SamAiProvider;
  let apiKey = getKeyFor(provider) || null;

  // Se o provedor escolhido não tem chave, mas o servidor já tem Groq gratuita ativa,
  // usa automaticamente a Groq do servidor para que qualquer usuário possa usar de imediato!
  if (!apiKey && process.env.GROQ_API_KEY) {
    provider = "groq";
    apiKey = process.env.GROQ_API_KEY.trim();
  }

  return {
    provider,
    apiKey,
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
