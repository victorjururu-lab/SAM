/**
 * Sistema de Personalização Total do SAM:
 * Cores de todas as superfícies, balões e caixas de diálogo, papel de fundo,
 * tipografia, formatos, densidade e posicionamento de todos os elementos.
 */

export type SamFontChoice = "SANS" | "SERIF" | "MONO" | "SYSTEM";
export type SamHeadingFontChoice = "SERIF" | "SANS" | "MONO";
export type SamPanelSide = "left" | "right";
export type SamRibbonPosition = "left" | "right" | "top" | "hidden";
export type SamBarPosition = "top" | "bottom";
export type SamNoteWidthMode = "NARROW" | "MEDIUM" | "WIDE" | "FULL";
export type SamNoteAlignMode = "CENTER" | "LEFT";
export type SamRadiusStyle = "SHARP" | "SOFT" | "ROUNDED" | "PILL";
export type SamChatBubbleStyle = "CLASSIC" | "CARD" | "SOFT" | "MINIMAL";
export type SamDensityMode = "COMPACT" | "BALANCED" | "SPACIOUS";
export type SamElevationMode = "FLAT" | "SUBTLE" | "ELEVATED" | "GLASS";
export type SamBackgroundType = "SOLID" | "GRADIENT" | "PATTERN" | "IMAGE";
export type SamPaperPattern = "NONE" | "DOTS" | "LINES" | "GRID";

export interface SamAppearanceColors {
  /** Fundo principal das anotações */
  canvasBg: string;
  /** Fundo das barras laterais (Pastas e Ribbon) */
  surfaceBg: string;
  /** Fundo das caixas de diálogo, modais, menus e cartões */
  elevatedBg: string;
  /** Fundo de botões sutis e estados de hover */
  subtleBg: string;
  /** Cor das bordas e divisórias */
  borderColor: string;

  /** Cor do texto principal das anotações */
  inkPrimary: string;
  /** Cor do texto secundário e legendas */
  inkMuted: string;
  /** Cor dos títulos das notas (H1–H6) */
  headingColor: string;

  /** Cor principal de destaque, botões e marcações */
  accentColor: string;
  /** Cor dos hyperlinks clicáveis [[Nota]] */
  wikiLinkColor: string;

  /** Balões e caixas do Assistente de IA */
  chatPanelBg: string;
  chatUserBubbleBg: string;
  chatUserBubbleText: string;
  chatAiBubbleBg: string;
  chatAiBubbleText: string;
  chatInputBg: string;
}

export interface SamAppearanceBackground {
  type: SamBackgroundType;
  gradientFrom: string;
  gradientTo: string;
  gradientAngle: number;
  pattern: SamPaperPattern;
  patternOpacity: number;
  imageUrl: string;
  imageOpacity: number;
  imageBlur: number;
}

export interface SamAppearanceLayout {
  ribbonPosition: SamRibbonPosition;
  sidebarPosition: SamPanelSide;
  aiPanelPosition: SamPanelSide;
  topbarPosition: SamBarPosition;
  mobileNavPosition: SamBarPosition;
  sidebarWidth: number;
  aiPanelWidth: number;
  noteWidth: SamNoteWidthMode;
  noteAlignment: SamNoteAlignMode;
  showTabBar: boolean;
  showPageHeaderExtras: boolean;
  showTagsAndAliases: boolean;
  zenMode: boolean;
}

export interface SamAppearanceTypography {
  bodyFont: SamFontChoice;
  headingFont: SamHeadingFontChoice;
  fontSizePx: number;
  lineHeight: number;
  radiusStyle: SamRadiusStyle;
  chatBubbleStyle: SamChatBubbleStyle;
  density: SamDensityMode;
  elevation: SamElevationMode;
}

export type SamAutoCorrectMode = "DESKTOP_ONLY" | "ALWAYS" | "OFF";

export interface SamSpellcheckConfig {
  /** Ativa o sublinhado ortográfico nativo do navegador (spellCheck=true) */
  nativeSpellCheck: boolean;
  /** Controla a autocorreção automática ao digitar (padrão: só no PC) */
  autoCorrectMode: SamAutoCorrectMode;
  /** Primeira letra maiúscula automática após ponto final, ! ou ? */
  autoCapitalize: boolean;
  /** Palavras que o autocorretor nunca deve alterar (ex.: nomes próprios / RPG) */
  ignoredWords: string[];
}

export interface SamAppearanceConfig {
  presetId: string;
  isDark: boolean;
  colors: SamAppearanceColors;
  background: SamAppearanceBackground;
  layout: SamAppearanceLayout;
  typography: SamAppearanceTypography;
  spellcheck: SamSpellcheckConfig;
}

export interface SamThemePreset {
  id: string;
  name: string;
  subtitle: string;
  isDark: boolean;
  colors: SamAppearanceColors;
  background?: Partial<SamAppearanceBackground>;
  typography?: Partial<SamAppearanceTypography>;
}

export const SAM_THEME_PRESETS: SamThemePreset[] = [
  {
    id: "parchment-ink",
    name: "Pergaminho & Nanquim",
    subtitle: "Padrão inspirado na logo do SAM",
    isDark: false,
    colors: {
      canvasBg: "#FAF5ED",
      surfaceBg: "#F2EAE0",
      elevatedBg: "#FFFDF9",
      subtleBg: "#E8DDD0",
      borderColor: "#DFD3C3",
      inkPrimary: "#1D1917",
      inkMuted: "#7E746B",
      headingColor: "#181513",
      accentColor: "#A82D26",
      wikiLinkColor: "#A82D26",
      chatPanelBg: "#F4ECE1",
      chatUserBubbleBg: "#A82D26",
      chatUserBubbleText: "#FFF9F5",
      chatAiBubbleBg: "#FFFDF9",
      chatAiBubbleText: "#1D1917",
      chatInputBg: "#FFFDF9",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SERIF" },
  },
  {
    id: "sumi-dark",
    name: "Nanquim Noturno",
    subtitle: "Carvão fosco e carmesim suave",
    isDark: true,
    colors: {
      canvasBg: "#161412",
      surfaceBg: "#1E1B18",
      elevatedBg: "#26221F",
      subtleBg: "#312C27",
      borderColor: "#36302B",
      inkPrimary: "#EFE6D8",
      inkMuted: "#9C9082",
      headingColor: "#F6EFE4",
      accentColor: "#CE4D45",
      wikiLinkColor: "#DE625A",
      chatPanelBg: "#1C1916",
      chatUserBubbleBg: "#A82D26",
      chatUserBubbleText: "#FFF8F2",
      chatAiBubbleBg: "#26221F",
      chatAiBubbleText: "#EFE6D8",
      chatInputBg: "#26221F",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SERIF" },
  },
  {
    id: "snow-minimal",
    name: "Papel Neve",
    subtitle: "Branco puro ultralimpo",
    isDark: false,
    colors: {
      canvasBg: "#FFFFFF",
      surfaceBg: "#F7F7F8",
      elevatedBg: "#FFFFFF",
      subtleBg: "#ECEEF1",
      borderColor: "#E4E6EB",
      inkPrimary: "#171923",
      inkMuted: "#6B7280",
      headingColor: "#111827",
      accentColor: "#2563EB",
      wikiLinkColor: "#2563EB",
      chatPanelBg: "#F9FAFB",
      chatUserBubbleBg: "#2563EB",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#FFFFFF",
      chatAiBubbleText: "#171923",
      chatInputBg: "#FFFFFF",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SANS" },
  },
  {
    id: "sepia-book",
    name: "Caderno Sépia",
    subtitle: "Leitura clássica com linhas pautadas",
    isDark: false,
    colors: {
      canvasBg: "#F6EBD8",
      surfaceBg: "#ECDEC5",
      elevatedBg: "#FBF3E4",
      subtleBg: "#E2D1B3",
      borderColor: "#D6C3A3",
      inkPrimary: "#33261B",
      inkMuted: "#7E6954",
      headingColor: "#261B12",
      accentColor: "#9A4A24",
      wikiLinkColor: "#9A4A24",
      chatPanelBg: "#EFE2CB",
      chatUserBubbleBg: "#8B4320",
      chatUserBubbleText: "#FFF8EF",
      chatAiBubbleBg: "#FBF3E4",
      chatAiBubbleText: "#33261B",
      chatInputBg: "#FBF3E4",
    },
    background: { type: "PATTERN", pattern: "LINES", patternOpacity: 0.35 },
    typography: { bodyFont: "SERIF", headingFont: "SERIF" },
  },
  {
    id: "forest-calm",
    name: "Floresta Serena",
    subtitle: "Verde musgo e papel natural",
    isDark: false,
    colors: {
      canvasBg: "#F4F7F3",
      surfaceBg: "#E9EFE8",
      elevatedBg: "#FCFDFC",
      subtleBg: "#DCE6DB",
      borderColor: "#CEDBCE",
      inkPrimary: "#1A261E",
      inkMuted: "#5E7265",
      headingColor: "#132017",
      accentColor: "#2E6F4E",
      wikiLinkColor: "#2E6F4E",
      chatPanelBg: "#ECF2EB",
      chatUserBubbleBg: "#2E6F4E",
      chatUserBubbleText: "#F7FBF8",
      chatAiBubbleBg: "#FCFDFC",
      chatAiBubbleText: "#1A261E",
      chatInputBg: "#FCFDFC",
    },
    background: { type: "PATTERN", pattern: "DOTS", patternOpacity: 0.4 },
    typography: { bodyFont: "SANS", headingFont: "SERIF" },
  },
  {
    id: "lavender-dusk",
    name: "Ametista Suave",
    subtitle: "Lilás delicado e confortável",
    isDark: false,
    colors: {
      canvasBg: "#F8F6FC",
      surfaceBg: "#EFEBF7",
      elevatedBg: "#FFFFFF",
      subtleBg: "#E4DDF1",
      borderColor: "#DBD3EB",
      inkPrimary: "#231D30",
      inkMuted: "#6F6685",
      headingColor: "#1A1426",
      accentColor: "#6D4AFF",
      wikiLinkColor: "#6D4AFF",
      chatPanelBg: "#F2EEF9",
      chatUserBubbleBg: "#6D4AFF",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#FFFFFF",
      chatAiBubbleText: "#231D30",
      chatInputBg: "#FFFFFF",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SANS" },
  },
  {
    id: "midnight-ocean",
    name: "Meia-Noite Oceano",
    subtitle: "Azul profundo para foco à noite",
    isDark: true,
    colors: {
      canvasBg: "#0F1724",
      surfaceBg: "#152033",
      elevatedBg: "#1C2A42",
      subtleBg: "#243654",
      borderColor: "#2A3E5E",
      inkPrimary: "#E7EFF9",
      inkMuted: "#8EA4C2",
      headingColor: "#F5F9FF",
      accentColor: "#38BDF8",
      wikiLinkColor: "#5CCBF9",
      chatPanelBg: "#131D2E",
      chatUserBubbleBg: "#0284C7",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#1C2A42",
      chatAiBubbleText: "#E7EFF9",
      chatInputBg: "#1C2A42",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SANS" },
  },
  {
    id: "magenta-amoled",
    name: "Neon Magenta AMOLED",
    subtitle: "Preto puro com magenta vibrante e ameixa",
    isDark: true,
    colors: {
      canvasBg: "#000000",
      surfaceBg: "#000000",
      elevatedBg: "#000000",
      subtleBg: "#45113e",
      borderColor: "#45113e",
      inkPrimary: "#ffffff",
      inkMuted: "#ffffff",
      headingColor: "#ffffff",
      accentColor: "#ff33da",
      wikiLinkColor: "#ff33da",
      chatPanelBg: "#000000",
      chatUserBubbleBg: "#ca0765",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#63078d",
      chatAiBubbleText: "#ffffff",
      chatInputBg: "#ff33da",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SANS" },
  },
  {
    id: "amoled-obsidian",
    name: "Obsidiana Pura",
    subtitle: "Preto AMOLED minimalista em grafite neutro",
    isDark: true,
    colors: {
      canvasBg: "#000000",
      surfaceBg: "#0A0A0A",
      elevatedBg: "#121212",
      subtleBg: "#1F1F1F",
      borderColor: "#262626",
      inkPrimary: "#F5F5F5",
      inkMuted: "#A3A3A3",
      headingColor: "#FFFFFF",
      accentColor: "#E5E5E5",
      wikiLinkColor: "#93C5FD",
      chatPanelBg: "#070707",
      chatUserBubbleBg: "#262626",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#141414",
      chatAiBubbleText: "#F5F5F5",
      chatInputBg: "#141414",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SANS" },
  },
  {
    id: "dracula-velvet",
    name: "Noite Violeta",
    subtitle: "Roxo-grafite confortável com lilás",
    isDark: true,
    colors: {
      canvasBg: "#1E1F29",
      surfaceBg: "#252635",
      elevatedBg: "#2D2F41",
      subtleBg: "#393C52",
      borderColor: "#42455E",
      inkPrimary: "#F2F2F8",
      inkMuted: "#A7AAC7",
      headingColor: "#FFFFFF",
      accentColor: "#BD93F9",
      wikiLinkColor: "#FF79C6",
      chatPanelBg: "#21222E",
      chatUserBubbleBg: "#6B46C1",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#2D2F41",
      chatAiBubbleText: "#F2F2F8",
      chatInputBg: "#2D2F41",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SANS" },
  },
  {
    id: "emerald-night",
    name: "Bosque Noturno",
    subtitle: "Verde escuro profundo com destaque menta",
    isDark: true,
    colors: {
      canvasBg: "#0D1714",
      surfaceBg: "#12201C",
      elevatedBg: "#182B25",
      subtleBg: "#213A32",
      borderColor: "#28463C",
      inkPrimary: "#E7F4EF",
      inkMuted: "#8BB0A3",
      headingColor: "#F3FCF8",
      accentColor: "#34D399",
      wikiLinkColor: "#6EE7B7",
      chatPanelBg: "#101B17",
      chatUserBubbleBg: "#059669",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#182B25",
      chatAiBubbleText: "#E7F4EF",
      chatInputBg: "#182B25",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SERIF" },
  },
  {
    id: "amber-espresso",
    name: "Café & Âmbar",
    subtitle: "Marrom quente e dourado suave para leitura",
    isDark: true,
    colors: {
      canvasBg: "#19130F",
      surfaceBg: "#221A14",
      elevatedBg: "#2C221B",
      subtleBg: "#3B2E24",
      borderColor: "#46362A",
      inkPrimary: "#F5E9DC",
      inkMuted: "#B29B86",
      headingColor: "#FCF4EA",
      accentColor: "#F59E0B",
      wikiLinkColor: "#FBBF24",
      chatPanelBg: "#1D1611",
      chatUserBubbleBg: "#B45309",
      chatUserBubbleText: "#FFF8EE",
      chatAiBubbleBg: "#2C221B",
      chatAiBubbleText: "#F5E9DC",
      chatInputBg: "#2C221B",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SERIF", headingFont: "SERIF" },
  },
  {
    id: "nord-frost",
    name: "Ártico Escuro",
    subtitle: "Azul-cinza fosco e ciano gelo",
    isDark: true,
    colors: {
      canvasBg: "#1F242E",
      surfaceBg: "#262C38",
      elevatedBg: "#2E3544",
      subtleBg: "#3A4254",
      borderColor: "#434C5E",
      inkPrimary: "#E5E9F0",
      inkMuted: "#9BA5B8",
      headingColor: "#ECEFF4",
      accentColor: "#88C0D0",
      wikiLinkColor: "#8FBCBB",
      chatPanelBg: "#222732",
      chatUserBubbleBg: "#5E81AC",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#2E3544",
      chatAiBubbleText: "#E5E9F0",
      chatInputBg: "#2E3544",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SANS" },
  },
  {
    id: "graphite-rose",
    name: "Grafite & Rosa",
    subtitle: "Cinza escuro elegante com rosa suave",
    isDark: true,
    colors: {
      canvasBg: "#17161A",
      surfaceBg: "#1F1D23",
      elevatedBg: "#28252D",
      subtleBg: "#35313C",
      borderColor: "#3D3846",
      inkPrimary: "#F4EFF5",
      inkMuted: "#AA9FB2",
      headingColor: "#FFFFFF",
      accentColor: "#F472B6",
      wikiLinkColor: "#F9A8D4",
      chatPanelBg: "#1B191E",
      chatUserBubbleBg: "#BE185D",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#28252D",
      chatAiBubbleText: "#F4EFF5",
      chatInputBg: "#28252D",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SANS" },
  },
  {
    id: "sky-breeze",
    name: "Brisa Celeste",
    subtitle: "Claro e arejado com azul suave",
    isDark: false,
    colors: {
      canvasBg: "#F3F8FC",
      surfaceBg: "#E8F1F8",
      elevatedBg: "#FFFFFF",
      subtleBg: "#D9E8F5",
      borderColor: "#C8DCF0",
      inkPrimary: "#12263A",
      inkMuted: "#55708A",
      headingColor: "#0B1D2E",
      accentColor: "#0284C7",
      wikiLinkColor: "#0369A1",
      chatPanelBg: "#ECF4FA",
      chatUserBubbleBg: "#0284C7",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#FFFFFF",
      chatAiBubbleText: "#12263A",
      chatInputBg: "#FFFFFF",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SANS" },
  },
  {
    id: "sakura-milk",
    name: "Creme Rosado",
    subtitle: "Papel rosado leve com toque framboesa",
    isDark: false,
    colors: {
      canvasBg: "#FCF5F7",
      surfaceBg: "#F5E9EE",
      elevatedBg: "#FFFFFF",
      subtleBg: "#ECDAE2",
      borderColor: "#E4CDD7",
      inkPrimary: "#2B1820",
      inkMuted: "#7E5D6B",
      headingColor: "#211017",
      accentColor: "#E11D48",
      wikiLinkColor: "#BE123C",
      chatPanelBg: "#F7ECF1",
      chatUserBubbleBg: "#E11D48",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#FFFFFF",
      chatAiBubbleText: "#2B1820",
      chatInputBg: "#FFFFFF",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SERIF" },
  },
  {
    id: "high-contrast",
    name: "Alto Contraste",
    subtitle: "Máxima legibilidade em preto e branco",
    isDark: false,
    colors: {
      canvasBg: "#FFFFFF",
      surfaceBg: "#F2F2F2",
      elevatedBg: "#FFFFFF",
      subtleBg: "#E0E0E0",
      borderColor: "#1A1A1A",
      inkPrimary: "#000000",
      inkMuted: "#333333",
      headingColor: "#000000",
      accentColor: "#000000",
      wikiLinkColor: "#B00020",
      chatPanelBg: "#F7F7F7",
      chatUserBubbleBg: "#000000",
      chatUserBubbleText: "#FFFFFF",
      chatAiBubbleBg: "#FFFFFF",
      chatAiBubbleText: "#000000",
      chatInputBg: "#FFFFFF",
    },
    background: { type: "SOLID", pattern: "NONE" },
    typography: { bodyFont: "SANS", headingFont: "SANS" },
  },
];

export const DEFAULT_APPEARANCE: SamAppearanceConfig = {
  presetId: "parchment-ink",
  isDark: false,
  colors: { ...SAM_THEME_PRESETS[0].colors },
  background: {
    type: "SOLID",
    gradientFrom: "#FAF5ED",
    gradientTo: "#EFE1CE",
    gradientAngle: 145,
    pattern: "NONE",
    patternOpacity: 0.35,
    imageUrl: "",
    imageOpacity: 0.16,
    imageBlur: 0,
  },
  layout: {
    ribbonPosition: "left",
    sidebarPosition: "left",
    aiPanelPosition: "right",
    topbarPosition: "top",
    mobileNavPosition: "bottom",
    sidebarWidth: 244,
    aiPanelWidth: 368,
    noteWidth: "MEDIUM",
    noteAlignment: "CENTER",
    showTabBar: true,
    showPageHeaderExtras: true,
    showTagsAndAliases: true,
    zenMode: false,
  },
  typography: {
    bodyFont: "SANS",
    headingFont: "SERIF",
    fontSizePx: 15,
    lineHeight: 1.65,
    radiusStyle: "SOFT",
    chatBubbleStyle: "CLASSIC",
    density: "BALANCED",
    elevation: "SUBTLE",
  },
  spellcheck: {
    nativeSpellCheck: true,
    autoCorrectMode: "DESKTOP_ONLY",
    autoCapitalize: true,
    ignoredWords: [],
  },
};

/** Converte `#RRGGBB` para triplet HSL usado pelas variáveis Tailwind (`H S% L%`) */
export function hexToHslObject(hex: string): { h: number; s: number; l: number } {
  const clean = (hex || "#FAF5ED").replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }

  return {
    h: Math.round(h),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

export function hexToHslTriplet(hex: string): string {
  const { h, s, l } = hexToHslObject(hex);
  return `${h} ${s}% ${l}%`;
}

export function deriveHslShift(
  hex: string,
  deltaL: number,
  satScale = 1
): string {
  const { h, s, l } = hexToHslObject(hex);
  const nextL = Math.max(4, Math.min(97, l + deltaL));
  const nextS = Math.max(0, Math.min(100, Math.round(s * satScale)));
  return `${h} ${nextS}% ${nextL}%`;
}

export function getContrastForegroundTriplet(hex: string): string {
  const { l } = hexToHslObject(hex);
  return l > 62 ? "20 12% 10%" : "38 60% 97%";
}
