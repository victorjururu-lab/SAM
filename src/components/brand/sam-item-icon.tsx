"use client";

import React from "react";
import {
  AlertTriangle,
  Archive,
  BookA,
  BookOpen,
  Bookmark,
  Briefcase,
  CheckCircle2,
  Compass,
  Feather,
  FileText,
  Flame,
  Folder,
  FolderOpen,
  Globe,
  GraduationCap,
  Heart,
  Home,
  Info,
  Layers,
  LayoutGrid,
  Leaf,
  Lightbulb,
  Map as MapIcon,
  Music,
  Network,
  Palette,
  Sparkles,
  Star,
  Target,
  Vault,
} from "lucide-react";
import type { VaultItemKind } from "@/types/workspace";
import { cn } from "@/lib/utils/cn";

export const SAM_NOTE_ICON_KEYS = [
  "file",
  "book",
  "lightbulb",
  "bookmark",
  "compass",
  "feather",
  "star",
  "target",
  "heart",
  "flame",
  "map",
  "music",
] as const;

export const SAM_VAULT_ICON_KEYS = [
  "home",
  "briefcase",
  "feather",
  "graduation",
  "leaf",
  "palette",
  "book",
  "globe",
] as const;

export const SAM_CALLOUT_ICON_KEYS = [
  "lightbulb",
  "info",
  "warning",
  "check",
  "flame",
  "bookmark",
  "sparkles",
  "target",
] as const;

/**
 * Converte chaves de ícone ou emojis legados salvos em chaves Lucide monocromáticas.
 */
export function normalizeIconKey(raw?: string | null): string {
  if (!raw) return "";
  const v = raw.trim();
  const legacyMap: Record<string, string> = {
    "📝": "file",
    "📓": "book",
    "📚": "book",
    "📖": "book",
    "🎨": "palette",
    "🖼️": "palette",
    "🏠": "home",
    "💼": "briefcase",
    "🐉": "feather",
    "🗡️": "feather",
    "⚔️": "feather",
    "🎓": "graduation",
    "🌿": "leaf",
    "🌎": "globe",
    "✈️": "compass",
    "🧭": "compass",
    "💡": "lightbulb",
    "📌": "bookmark",
    "⭐": "star",
    "🎯": "target",
    "🔥": "flame",
    "❤️": "heart",
    "🎵": "music",
    "🗺️": "map",
    "📊": "grid",
    "📋": "file",
    "📂": "folder",
    "📁": "folder",
    "🕸️": "network",
    "✨": "sparkles",
    "⚠️": "warning",
    "ℹ️": "info",
    "✅": "check",
    "🥐": "bookmark",
    "🍽️": "bookmark",
    "🏰": "compass",
    "🗓️": "bookmark",
    "📔": "book",
    "🎙️": "music",
  };
  return legacyMap[v] ?? v.toLowerCase();
}

function renderIconByKey(key: string, className: string) {
  switch (key) {
    case "palette":
      return <Palette className={className} />;
    case "folder":
      return <Folder className={className} />;
    case "folder-open":
      return <FolderOpen className={className} />;
    case "grid":
      return <LayoutGrid className={className} />;
    case "network":
      return <Network className={className} />;
    case "home":
      return <Home className={className} />;
    case "briefcase":
      return <Briefcase className={className} />;
    case "feather":
      return <Feather className={className} />;
    case "graduation":
      return <GraduationCap className={className} />;
    case "leaf":
      return <Leaf className={className} />;
    case "book":
      return <BookOpen className={className} />;
    case "globe":
      return <Globe className={className} />;
    case "lightbulb":
      return <Lightbulb className={className} />;
    case "bookmark":
      return <Bookmark className={className} />;
    case "compass":
      return <Compass className={className} />;
    case "star":
      return <Star className={className} />;
    case "target":
      return <Target className={className} />;
    case "heart":
      return <Heart className={className} />;
    case "flame":
      return <Flame className={className} />;
    case "map":
      return <MapIcon className={className} />;
    case "music":
      return <Music className={className} />;
    case "sparkles":
      return <Sparkles className={className} />;
    case "warning":
      return <AlertTriangle className={className} />;
    case "info":
      return <Info className={className} />;
    case "check":
      return <CheckCircle2 className={className} />;
    case "layers":
      return <Layers className={className} />;
    case "archive":
      return <Archive className={className} />;
    case "vault":
      return <Vault className={className} />;
    default:
      return <FileText className={className} />;
  }
}

/**
 * Ícone minimalista monocromático para Notas, Pastas, Quadros (Canvas), Coleções e Grafo.
 * Adapta-se automaticamente às cores do tema escolhido pelo usuário (currentColor).
 */
export function SamPageIcon({
  kind,
  iconValue,
  open = false,
  className = "w-3.5 h-3.5",
}: {
  kind?: VaultItemKind | "GRAPH_GLOBAL" | null;
  iconValue?: string | null;
  open?: boolean;
  className?: string;
}) {
  const cls = cn("shrink-0", className);
  if (kind === "CANVAS") return <Palette className={cls} />;
  if (kind === "GLOSSARY") return <BookA className={cls} />;
  if (kind === "COLLECTION") return <LayoutGrid className={cls} />;
  if (kind === "GRAPH_GLOBAL") return <Network className={cls} />;
  if (kind === "FOLDER") {
    return open ? <FolderOpen className={cls} /> : <Folder className={cls} />;
  }

  const key = normalizeIconKey(iconValue);
  if (key && key !== "file") {
    return renderIconByKey(key, cls);
  }
  return <FileText className={cls} />;
}

/** Ícone minimalista monocromático para Cofres (Vaults) */
export function SamVaultIcon({
  icon,
  className = "w-4 h-4",
}: {
  icon?: string | null;
  className?: string;
}) {
  const key = normalizeIconKey(icon);
  const cls = cn("shrink-0", className);
  return renderIconByKey(key || "vault", cls);
}

/** Ícone minimalista monocromático para blocos de destaque (Callouts) */
export function SamCalloutIcon({
  icon,
  iconValue,
  className = "w-4 h-4",
}: {
  icon?: string | null;
  iconValue?: string | null;
  className?: string;
}) {
  const key = normalizeIconKey(iconValue ?? icon);
  const cls = cn("shrink-0", className);
  return renderIconByKey(key || "lightbulb", cls);
}
