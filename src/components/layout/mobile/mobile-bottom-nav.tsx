"use client";

import React from "react";
import {
  Download,
  FilePlus2,
  FolderOpen,
  Search,
  Sparkles,
  Vault,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { usePwaInstall } from "@/components/pwa/pwa-register";
import { useAppearanceStore } from "@/stores/appearance-store";
import { cn } from "@/lib/utils/cn";

/**
 * Barra inferior exclusiva para celular (estilo aplicativo nativo).
 * Permite navegar com o polegar entre Pastas, Busca, Nova Nota, Assistente IA e Cofres.
 */
export function MobileBottomNav() {
  const {
    isSidebarOpen,
    setSidebarOpen,
    isAiPanelOpen,
    setAiPanelOpen,
    setConnectionsPanelOpen,
    setSearchOpen,
    createPage,
    setVaultSwitcherOpen,
  } = useWorkspaceStore();

  const { canInstall, installApp } = usePwaInstall();
  const mobilePos = useAppearanceStore((s) => s.config.layout.mobileNavPosition);

  return (
    <nav
      aria-label="Navegação mobile"
      className={cn(
        "md:hidden shrink-0 bg-sam-surface/95 backdrop-blur-md z-30 select-none",
        mobilePos === "top"
          ? "border-b border-sam-border"
          : "border-t border-sam-border pb-safe"
      )}
    >
      <div className="grid grid-cols-5 h-14 items-center px-1">
        <MobileTabBtn
          active={isSidebarOpen}
          icon={<FolderOpen className="w-5 h-5" />}
          label="Notas"
          onClick={() => {
            setAiPanelOpen(false);
            setConnectionsPanelOpen(false);
            setSidebarOpen(!isSidebarOpen);
          }}
        />

        <MobileTabBtn
          icon={<Search className="w-5 h-5" />}
          label="Buscar"
          onClick={() => {
            setSidebarOpen(false);
            setAiPanelOpen(false);
            setConnectionsPanelOpen(false);
            setSearchOpen(true);
          }}
        />

        <MobileTabBtn
          highlight
          icon={<FilePlus2 className="w-5 h-5" />}
          label="Nova"
          onClick={() => {
            setSidebarOpen(false);
            setAiPanelOpen(false);
            setConnectionsPanelOpen(false);
            createPage({ navigate: true });
          }}
        />

        <MobileTabBtn
          active={isAiPanelOpen}
          icon={<Sparkles className="w-5 h-5" />}
          label="Assistente"
          onClick={() => {
            setSidebarOpen(false);
            setConnectionsPanelOpen(false);
            setAiPanelOpen(!isAiPanelOpen);
          }}
        />

        {canInstall ? (
          <MobileTabBtn
            icon={<Download className="w-5 h-5" />}
            label="Instalar"
            onClick={installApp}
          />
        ) : (
          <MobileTabBtn
            icon={<Vault className="w-5 h-5" />}
            label="Cofres"
            onClick={() => {
              setSidebarOpen(false);
              setAiPanelOpen(false);
              setConnectionsPanelOpen(false);
              setVaultSwitcherOpen(true);
            }}
          />
        )}
      </div>
    </nav>
  );
}

function MobileTabBtn({
  icon,
  label,
  active,
  highlight,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  highlight?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors",
        highlight
          ? "text-sam-accent font-semibold"
          : active
            ? "text-sam-accent font-medium"
            : "text-sam-ink-muted active:text-sam-ink-primary"
      )}
    >
      <span
        className={cn(
          "p-1 rounded-full transition-colors",
          highlight && "bg-sam-accent text-sam-accent-fg px-2.5",
          active && !highlight && "bg-sam-accent-soft"
        )}
      >
        {icon}
      </span>
      <span className="text-[10px] leading-none">{label}</span>
    </button>
  );
}
