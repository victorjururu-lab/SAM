"use client";

import { create } from "zustand";
import {
  DEFAULT_APPEARANCE,
  deriveHslShift,
  getContrastForegroundTriplet,
  hexToHslObject,
  hexToHslTriplet,
  SAM_THEME_PRESETS,
  type SamAppearanceBackground,
  type SamAppearanceColors,
  type SamAppearanceConfig,
  type SamAppearanceLayout,
  type SamAppearanceTypography,
  type SamSpellcheckConfig,
} from "@/types/appearance";

const STORAGE_KEY = "sam_appearance_v1";

function mergeAppearance(
  raw?: Partial<SamAppearanceConfig> | null
): SamAppearanceConfig {
  if (!raw || typeof raw !== "object") return structuredClone(DEFAULT_APPEARANCE);
  return {
    presetId: raw.presetId ?? DEFAULT_APPEARANCE.presetId,
    isDark: Boolean(raw.isDark),
    colors: { ...DEFAULT_APPEARANCE.colors, ...(raw.colors ?? {}) },
    background: { ...DEFAULT_APPEARANCE.background, ...(raw.background ?? {}) },
    layout: { ...DEFAULT_APPEARANCE.layout, ...(raw.layout ?? {}) },
    typography: { ...DEFAULT_APPEARANCE.typography, ...(raw.typography ?? {}) },
    spellcheck: {
      ...DEFAULT_APPEARANCE.spellcheck,
      ...(raw.spellcheck ?? {}),
      ignoredWords: Array.isArray(raw.spellcheck?.ignoredWords)
        ? raw.spellcheck.ignoredWords.filter((w): w is string => typeof w === "string")
        : [],
    },
  };
}

const FONT_STACKS: Record<SamAppearanceTypography["bodyFont"], string> = {
  SANS: "var(--font-sam-sans), Inter, system-ui, sans-serif",
  SERIF: "var(--font-sam-serif), Newsreader, Georgia, serif",
  MONO: "var(--font-sam-mono), 'JetBrains Mono', monospace",
  SYSTEM: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
};

const HEADING_STACKS: Record<SamAppearanceTypography["headingFont"], string> = {
  SERIF: "var(--font-sam-serif), Newsreader, Georgia, serif",
  SANS: "var(--font-sam-sans), Inter, system-ui, sans-serif",
  MONO: "var(--font-sam-mono), 'JetBrains Mono', monospace",
};

const RADIUS_MAP: Record<
  SamAppearanceTypography["radiusStyle"],
  { sm: string; md: string; lg: string; xl: string }
> = {
  SHARP: { sm: "0px", md: "2px", lg: "4px", xl: "6px" },
  SOFT: { sm: "6px", md: "10px", lg: "14px", xl: "20px" },
  ROUNDED: { sm: "10px", md: "16px", lg: "22px", xl: "28px" },
  PILL: { sm: "14px", md: "20px", lg: "26px", xl: "32px" },
};

const SHADOW_MAP: Record<SamAppearanceTypography["elevation"], string> = {
  FLAT: "none",
  SUBTLE: "0 4px 16px -6px rgba(15, 12, 10, 0.12), 0 1px 3px rgba(15, 12, 10, 0.06)",
  ELEVATED: "0 16px 38px -10px rgba(12, 10, 8, 0.24), 0 4px 12px -2px rgba(12, 10, 8, 0.12)",
  GLASS: "0 12px 32px -8px rgba(12, 10, 8, 0.18), inset 0 1px 0 rgba(255,255,255,0.22)",
};

/**
 * Aplica instantaneamente todas as cores, fontes, raios, sombras e preferências no DOM.
 */
export function applyAppearanceToDocument(config: SamAppearanceConfig) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const { colors, typography, isDark } = config;

  root.classList.toggle("dark", isDark);
  root.dataset.samElevation = typography.elevation;
  root.dataset.samDensity = typography.density;

  const inkSecondary = deriveHslShift(colors.inkPrimary, isDark ? -14 : 18, 0.85);
  const inkFaint = deriveHslShift(colors.inkMuted, isDark ? -16 : 16, 0.85);
  const borderStrong = deriveHslShift(colors.borderColor, isDark ? 8 : -10, 1);
  const accentHover = deriveHslShift(colors.accentColor, isDark ? 7 : -7, 1.05);
  const accentSoft = isDark
    ? `${hexToHslObject(colors.accentColor).h} ${Math.min(48, hexToHslObject(colors.accentColor).s)}% 19%`
    : `${hexToHslObject(colors.accentColor).h} ${Math.min(62, hexToHslObject(colors.accentColor).s)}% 92%`;
  const accentFg = getContrastForegroundTriplet(colors.accentColor);
  const radii = RADIUS_MAP[typography.radiusStyle] ?? RADIUS_MAP.SOFT;

  const vars: Record<string, string> = {
    "--sam-canvas": hexToHslTriplet(colors.canvasBg),
    "--sam-surface": hexToHslTriplet(colors.surfaceBg),
    "--sam-elevated": hexToHslTriplet(colors.elevatedBg),
    "--sam-subtle": hexToHslTriplet(colors.subtleBg),
    "--sam-border": hexToHslTriplet(colors.borderColor),
    "--sam-border-strong": borderStrong,

    "--sam-ink-primary": hexToHslTriplet(colors.inkPrimary),
    "--sam-ink-secondary": inkSecondary,
    "--sam-ink-muted": hexToHslTriplet(colors.inkMuted),
    "--sam-ink-faint": inkFaint,

    "--sam-accent": hexToHslTriplet(colors.accentColor),
    "--sam-accent-hover": accentHover,
    "--sam-accent-soft": accentSoft,
    "--sam-accent-fg": accentFg,

    "--sam-ai": hexToHslTriplet(colors.accentColor),
    "--sam-ai-soft": accentSoft,
    "--sam-ai-glow": accentHover,

    "--sam-heading-color": colors.headingColor,
    "--sam-wiki-link": colors.wikiLinkColor,

    "--sam-chat-panel-bg": colors.chatPanelBg,
    "--sam-chat-user-bg": colors.chatUserBubbleBg,
    "--sam-chat-user-fg": colors.chatUserBubbleText,
    "--sam-chat-ai-bg": colors.chatAiBubbleBg,
    "--sam-chat-ai-fg": colors.chatAiBubbleText,
    "--sam-chat-input-bg": colors.chatInputBg,

    "--sam-body-font": FONT_STACKS[typography.bodyFont] ?? FONT_STACKS.SANS,
    "--sam-heading-font": HEADING_STACKS[typography.headingFont] ?? HEADING_STACKS.SERIF,
    "--sam-note-font-size": `${typography.fontSizePx}px`,
    "--sam-note-line-height": String(typography.lineHeight),

    "--sam-radius-sm": radii.sm,
    "--sam-radius-md": radii.md,
    "--sam-radius-lg": radii.lg,
    "--sam-radius-xl": radii.xl,
    "--sam-shadow-float": SHADOW_MAP[typography.elevation] ?? SHADOW_MAP.SUBTLE,
  };

  for (const [key, val] of Object.entries(vars)) {
    root.style.setProperty(key, val);
  }
}

function saveToStorage(config: SamAppearanceConfig) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    window.localStorage.setItem("sam_theme", config.isDark ? "dark" : "light");
  } catch {
    // Ignora quota excedida (ex: imagem muito grande)
  }
}

interface AppearanceStore {
  config: SamAppearanceConfig;
  loaded: boolean;
  isCustomizerOpen: boolean;

  hydrateAppearance: () => void;
  setCustomizerOpen: (open: boolean) => void;
  applyPreset: (presetId: string) => void;
  toggleDarkLightQuick: () => void;
  updateColors: (patch: Partial<SamAppearanceColors>) => void;
  updateBackground: (patch: Partial<SamAppearanceBackground>) => void;
  updateLayout: (patch: Partial<SamAppearanceLayout>) => void;
  updateTypography: (patch: Partial<SamAppearanceTypography>) => void;
  updateSpellcheck: (patch: Partial<SamSpellcheckConfig>) => void;
  toggleZenMode: () => void;
  resetAppearance: () => void;
  exportAppearanceJson: () => string;
  importAppearanceJson: (jsonStr: string) => { ok: boolean; error?: string };
}

export const useAppearanceStore = create<AppearanceStore>((set, get) => ({
  config: structuredClone(DEFAULT_APPEARANCE),
  loaded: false,
  isCustomizerOpen: false,

  hydrateAppearance: () => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = mergeAppearance(JSON.parse(raw) as Partial<SamAppearanceConfig>);
        applyAppearanceToDocument(parsed);
        set({ config: parsed, loaded: true });
        return;
      }
    } catch {
      // Usa padrão
    }
    const fallback = structuredClone(DEFAULT_APPEARANCE);
    applyAppearanceToDocument(fallback);
    set({ config: fallback, loaded: true });
  },

  setCustomizerOpen: (open) => set({ isCustomizerOpen: open }),

  applyPreset: (presetId) => {
    const preset = SAM_THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const cur = get().config;
    const next: SamAppearanceConfig = {
      ...cur,
      presetId: preset.id,
      isDark: preset.isDark,
      colors: { ...preset.colors },
      background: {
        ...cur.background,
        ...(preset.background ?? { type: "SOLID", pattern: "NONE" }),
      },
      typography: {
        ...cur.typography,
        ...(preset.typography ?? {}),
      },
    };
    applyAppearanceToDocument(next);
    saveToStorage(next);
    set({ config: next });
  },

  toggleDarkLightQuick: () => {
    const cur = get().config;
    get().applyPreset(cur.isDark ? "parchment-ink" : "sumi-dark");
  },

  updateColors: (patch) => {
    const cur = get().config;
    const next: SamAppearanceConfig = {
      ...cur,
      presetId: "custom",
      colors: { ...cur.colors, ...patch },
    };
    // Ajusta automaticamente `isDark` com base na luminosidade do fundo escolhido
    if (patch.canvasBg) {
      next.isDark = hexToHslObject(patch.canvasBg).l < 42;
    }
    applyAppearanceToDocument(next);
    saveToStorage(next);
    set({ config: next });
  },

  updateBackground: (patch) => {
    const cur = get().config;
    const next: SamAppearanceConfig = {
      ...cur,
      background: { ...cur.background, ...patch },
    };
    applyAppearanceToDocument(next);
    saveToStorage(next);
    set({ config: next });
  },

  updateLayout: (patch) => {
    const cur = get().config;
    const next: SamAppearanceConfig = {
      ...cur,
      layout: { ...cur.layout, ...patch },
    };
    applyAppearanceToDocument(next);
    saveToStorage(next);
    set({ config: next });
  },

  updateTypography: (patch) => {
    const cur = get().config;
    const next: SamAppearanceConfig = {
      ...cur,
      typography: { ...cur.typography, ...patch },
    };
    applyAppearanceToDocument(next);
    saveToStorage(next);
    set({ config: next });
  },

  updateSpellcheck: (patch) => {
    const cur = get().config;
    const next: SamAppearanceConfig = {
      ...cur,
      spellcheck: { ...DEFAULT_APPEARANCE.spellcheck, ...cur.spellcheck, ...patch },
    };
    saveToStorage(next);
    set({ config: next });
  },

  toggleZenMode: () => {
    const cur = get().config;
    get().updateLayout({ zenMode: !cur.layout.zenMode });
  },

  resetAppearance: () => {
    const next = structuredClone(DEFAULT_APPEARANCE);
    applyAppearanceToDocument(next);
    saveToStorage(next);
    set({ config: next });
  },

  exportAppearanceJson: () => JSON.stringify(get().config, null, 2),

  importAppearanceJson: (jsonStr) => {
    try {
      const parsed = mergeAppearance(JSON.parse(jsonStr) as Partial<SamAppearanceConfig>);
      applyAppearanceToDocument(parsed);
      saveToStorage(parsed);
      set({ config: parsed });
      return { ok: true };
    } catch {
      return { ok: false, error: "Arquivo de tema inválido." };
    }
  },
}));
