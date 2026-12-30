"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Download,
  Image as ImageIcon,
  Layout,
  Paintbrush,
  Palette,
  RotateCcw,
  Sparkles,
  Type,
  Upload,
  X,
} from "lucide-react";
import { useAppearanceStore } from "@/stores/appearance-store";
import {
  DEFAULT_APPEARANCE,
  SAM_THEME_PRESETS,
  type SamAppearanceColors,
  type SamAutoCorrectMode,
  type SamBackgroundType,
  type SamBarPosition,
  type SamChatBubbleStyle,
  type SamDensityMode,
  type SamElevationMode,
  type SamFontChoice,
  type SamHeadingFontChoice,
  type SamNoteAlignMode,
  type SamNoteWidthMode,
  type SamPanelSide,
  type SamPaperPattern,
  type SamRadiusStyle,
  type SamRibbonPosition,
} from "@/types/appearance";
import { cn } from "@/lib/utils/cn";

type TabId = "THEMES" | "COLORS" | "BACKGROUND" | "LAYOUT" | "TYPOGRAPHY";

export function SamCustomizerDrawer() {
  const {
    config,
    isCustomizerOpen,
    setCustomizerOpen,
    applyPreset,
    updateColors,
    updateBackground,
    updateLayout,
    updateTypography,
    updateSpellcheck,
    resetAppearance,
    exportAppearanceJson,
    importAppearanceJson,
  } = useAppearanceStore();

  const [tab, setTab] = useState<TabId>("THEMES");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [ignoredWordDraft, setIgnoredWordDraft] = useState("");
  const bgFileInputRef = useRef<HTMLInputElement>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const spellcheck = config.spellcheck ?? DEFAULT_APPEARANCE.spellcheck;

  const handleAddIgnoredWord = () => {
    const clean = ignoredWordDraft.trim().toLowerCase();
    if (!clean) return;
    const current = spellcheck.ignoredWords ?? [];
    if (current.some((w) => w.toLowerCase() === clean)) {
      setIgnoredWordDraft("");
      return;
    }
    updateSpellcheck({ ignoredWords: [...current, clean] });
    setIgnoredWordDraft("");
  };

  useEffect(() => {
    if (!isCustomizerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setCustomizerOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isCustomizerOpen, setCustomizerOpen]);

  if (!isCustomizerOpen) return null;

  const handleUploadBgImage = (files: FileList | null) => {
    const file = files?.[0];
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result ?? "");
      const img = new window.Image();
      img.onload = () => {
        try {
          const maxDim = 1600;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, w);
          canvas.height = Math.max(1, h);
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("no ctx");
          ctx.drawImage(img, 0, 0, w, h);
          const compressed = canvas.toDataURL("image/jpeg", 0.78);
          const finalUrl = compressed.length < rawUrl.length ? compressed : rawUrl;
          if (finalUrl.length > 1_800_000) {
            setStatusMsg("Imagem muito grande para salvar no navegador. Escolha uma foto menor.");
            setTimeout(() => setStatusMsg(null), 4000);
            return;
          }
          updateBackground({ type: "IMAGE", imageUrl: finalUrl });
          setStatusMsg("Imagem de fundo aplicada e otimizada!");
          setTimeout(() => setStatusMsg(null), 2500);
        } catch {
          if (rawUrl.length > 1_800_000) {
            setStatusMsg("Imagem muito grande para salvar no navegador. Escolha uma foto menor.");
            setTimeout(() => setStatusMsg(null), 4000);
            return;
          }
          updateBackground({ type: "IMAGE", imageUrl: rawUrl });
        }
      };
      img.onerror = () => {
        setStatusMsg("Não foi possível carregar essa imagem.");
        setTimeout(() => setStatusMsg(null), 3000);
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleExportTheme = () => {
    const json = exportAppearanceJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tema-sam-${config.presetId}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatusMsg("Tema exportado com sucesso!");
    setTimeout(() => setStatusMsg(null), 2500);
  };

  const handleImportTheme = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = importAppearanceJson(text);
    setStatusMsg(res.ok ? "Tema aplicado!" : res.error || "Arquivo inválido.");
    setTimeout(() => setStatusMsg(null), 2500);
  };

  const tabs: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: "THEMES", label: "Temas", icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: "COLORS", label: "Cores", icon: <Palette className="w-3.5 h-3.5" /> },
    { id: "BACKGROUND", label: "Fundo", icon: <ImageIcon className="w-3.5 h-3.5" /> },
    { id: "LAYOUT", label: "Posição", icon: <Layout className="w-3.5 h-3.5" /> },
    { id: "TYPOGRAPHY", label: "Texto", icon: <Type className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 pointer-events-none flex justify-end">
      {/* Backdrop suave só no celular para que no desktop dê para ver tudo mudar ao vivo */}
      <div
        onClick={() => setCustomizerOpen(false)}
        className="pointer-events-auto fixed inset-0 bg-black/35 md:bg-black/10"
      />

      <aside className="pointer-events-auto relative z-10 w-full max-w-[390px] h-dvh bg-sam-elevated border-l border-sam-border shadow-sam-float flex flex-col overflow-hidden text-xs">
        {/* Topo */}
        <div className="px-4 py-3 border-b border-sam-border bg-sam-surface flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Paintbrush className="w-4 h-4 text-sam-accent" />
            <div>
              <div className="font-serif text-sm font-semibold text-sam-ink-primary">
                Personalizar SAM
              </div>
              <div className="text-[10px] text-sam-ink-muted">
                Todas as mudanças aparecem na hora
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCustomizerOpen(false)}
            className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
            title="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Abas */}
        <div className="px-2.5 py-2 border-b border-sam-border bg-sam-surface/50 grid grid-cols-5 gap-1 shrink-0">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                "flex flex-col items-center justify-center gap-1 py-1.5 rounded-sam-sm text-[10px] font-medium transition-colors",
                tab === t.id
                  ? "bg-sam-accent text-sam-accent-fg shadow-2xs"
                  : "text-sam-ink-secondary hover:bg-sam-subtle"
              )}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-5">
          {statusMsg && (
            <div className="px-2.5 py-1.5 rounded-sam-sm bg-sam-accent-soft/50 border border-sam-accent/30 text-[11px] text-sam-accent font-medium">
              {statusMsg}
            </div>
          )}
          {/* ============================================================== TEMAS */}
          {tab === "THEMES" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                {SAM_THEME_PRESETS.map((preset) => {
                  const active = config.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset.id)}
                      className={cn(
                        "text-left p-2.5 rounded-sam-md border transition-all space-y-2",
                        active
                          ? "border-sam-accent ring-1 ring-sam-accent/40 bg-sam-accent-soft/35"
                          : "border-sam-border bg-sam-surface/60 hover:border-sam-borderStrong"
                      )}
                    >
                      {/* Prévia visual das cores do tema */}
                      <div
                        className="h-10 rounded-sam-sm border flex items-center justify-between px-2"
                        style={{
                          backgroundColor: preset.colors.canvasBg,
                          borderColor: preset.colors.borderColor,
                        }}
                      >
                        <div className="flex items-center gap-1">
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-black/15"
                            style={{ backgroundColor: preset.colors.surfaceBg }}
                          />
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-black/15"
                            style={{ backgroundColor: preset.colors.inkPrimary }}
                          />
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-black/15"
                            style={{ backgroundColor: preset.colors.accentColor }}
                          />
                        </div>
                        {active && <Check className="w-3.5 h-3.5 text-sam-accent" />}
                      </div>

                      <div>
                        <div className="font-semibold text-[11px] text-sam-ink-primary truncate">
                          {preset.name}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-sam-border space-y-2">
                <div className="font-medium text-sam-ink-primary">
                  Salvar ou compartilhar sua personalização
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportTheme}
                    className="flex-1 py-1.5 px-2.5 rounded-sam-sm bg-sam-surface border border-sam-border hover:border-sam-accent text-sam-ink-primary flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Exportar tema
                  </button>
                  <button
                    type="button"
                    onClick={() => importFileRef.current?.click()}
                    className="flex-1 py-1.5 px-2.5 rounded-sam-sm bg-sam-surface border border-sam-border hover:border-sam-accent text-sam-ink-primary flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Importar tema
                  </button>
                  <input
                    ref={importFileRef}
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={(e) => {
                      handleImportTheme(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </div>
              </div>
            </>
          )}

          {/* ============================================================== CORES */}
          {tab === "COLORS" && (
            <>
              <ColorGroup title="Fundo, Barras e Caixas de Diálogo">
                <ColorRow
                  label="Fundo das anotações"
                  value={config.colors.canvasBg}
                  onChange={(v) => updateColors({ canvasBg: v })}
                />
                <ColorRow
                  label="Barras laterais e menus"
                  value={config.colors.surfaceBg}
                  onChange={(v) => updateColors({ surfaceBg: v })}
                />
                <ColorRow
                  label="Caixas de diálogo, popups e cartões"
                  value={config.colors.elevatedBg}
                  onChange={(v) => updateColors({ elevatedBg: v })}
                />
                <ColorRow
                  label="Botões sutis e realce"
                  value={config.colors.subtleBg}
                  onChange={(v) => updateColors({ subtleBg: v })}
                />
                <ColorRow
                  label="Bordas e linhas divisórias"
                  value={config.colors.borderColor}
                  onChange={(v) => updateColors({ borderColor: v })}
                />
              </ColorGroup>

              <ColorGroup title="Textos, Títulos e Links">
                <ColorRow
                  label="Texto principal das notas"
                  value={config.colors.inkPrimary}
                  onChange={(v) => updateColors({ inkPrimary: v })}
                />
                <ColorRow
                  label="Títulos das notas (H1–H3)"
                  value={config.colors.headingColor}
                  onChange={(v) => updateColors({ headingColor: v })}
                />
                <ColorRow
                  label="Textos secundários e legendas"
                  value={config.colors.inkMuted}
                  onChange={(v) => updateColors({ inkMuted: v })}
                />
                <ColorRow
                  label="Cor de destaque (botões e seleção)"
                  value={config.colors.accentColor}
                  onChange={(v) => updateColors({ accentColor: v })}
                />
                <ColorRow
                  label="Links clicáveis entre notas [[Nota]]"
                  value={config.colors.wikiLinkColor}
                  onChange={(v) => updateColors({ wikiLinkColor: v })}
                />
              </ColorGroup>

              <ColorGroup title="Balões e Caixas do Assistente de IA">
                <ColorRow
                  label="Fundo da conversa do chat"
                  value={config.colors.chatPanelBg}
                  onChange={(v) => updateColors({ chatPanelBg: v })}
                />
                <ColorRow
                  label="Balão das suas mensagens (fundo)"
                  value={config.colors.chatUserBubbleBg}
                  onChange={(v) => updateColors({ chatUserBubbleBg: v })}
                />
                <ColorRow
                  label="Balão das suas mensagens (texto)"
                  value={config.colors.chatUserBubbleText}
                  onChange={(v) => updateColors({ chatUserBubbleText: v })}
                />
                <ColorRow
                  label="Balão do Assistente (fundo)"
                  value={config.colors.chatAiBubbleBg}
                  onChange={(v) => updateColors({ chatAiBubbleBg: v })}
                />
                <ColorRow
                  label="Balão do Assistente (texto)"
                  value={config.colors.chatAiBubbleText}
                  onChange={(v) => updateColors({ chatAiBubbleText: v })}
                />
                <ColorRow
                  label="Caixa de digitar mensagem"
                  value={config.colors.chatInputBg}
                  onChange={(v) => updateColors({ chatInputBg: v })}
                />
              </ColorGroup>
            </>
          )}

          {/* ============================================================== FUNDO */}
          {tab === "BACKGROUND" && (
            <>
              <SectionTitle title="Estilo do fundo das anotações" />
              <PillGrid<SamBackgroundType>
                value={config.background.type}
                onChange={(type) => updateBackground({ type })}
                options={[
                  { value: "SOLID", label: "Cor sólida" },
                  { value: "PATTERN", label: "Folha de caderno" },
                  { value: "GRADIENT", label: "Gradiente" },
                  { value: "IMAGE", label: "Imagem" },
                ]}
              />

              {config.background.type === "SOLID" && (
                <ColorRow
                  label="Cor do fundo das anotações"
                  value={config.colors.canvasBg}
                  onChange={(v) => updateColors({ canvasBg: v })}
                />
              )}

              {config.background.type === "PATTERN" && (
                <div className="space-y-3">
                  <SectionTitle title="Tipo de folha" />
                  <PillGrid<SamPaperPattern>
                    value={config.background.pattern}
                    onChange={(pattern) => updateBackground({ pattern })}
                    options={[
                      { value: "DOTS", label: "Pontilhado" },
                      { value: "LINES", label: "Pautado (linhas)" },
                      { value: "GRID", label: "Quadriculado" },
                      { value: "NONE", label: "Liso" },
                    ]}
                  />
                  <SliderRow
                    label="Intensidade da textura"
                    value={Math.round(config.background.patternOpacity * 100)}
                    min={10}
                    max={90}
                    suffix="%"
                    onChange={(v) => updateBackground({ patternOpacity: v / 100 })}
                  />
                </div>
              )}

              {config.background.type === "GRADIENT" && (
                <div className="space-y-3">
                  <ColorRow
                    label="Cor inicial do gradiente"
                    value={config.background.gradientFrom}
                    onChange={(v) => updateBackground({ gradientFrom: v })}
                  />
                  <ColorRow
                    label="Cor final do gradiente"
                    value={config.background.gradientTo}
                    onChange={(v) => updateBackground({ gradientTo: v })}
                  />
                  <SliderRow
                    label="Direção (ângulo)"
                    value={config.background.gradientAngle}
                    min={0}
                    max={360}
                    suffix="°"
                    onChange={(v) => updateBackground({ gradientAngle: v })}
                  />
                </div>
              )}

              {config.background.type === "IMAGE" && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] text-sam-ink-secondary block">
                      Endereço (URL) da imagem ou envie do seu aparelho
                    </label>
                    <input
                      type="text"
                      value={
                        config.background.imageUrl.startsWith("data:")
                          ? ""
                          : config.background.imageUrl
                      }
                      onChange={(e) =>
                        updateBackground({ imageUrl: e.target.value })
                      }
                      placeholder={
                        config.background.imageUrl.startsWith("data:")
                          ? "Foto do aparelho ativa — cole uma URL para substituir"
                          : "https://..."
                      }
                      className="w-full rounded-sam-sm bg-sam-surface border border-sam-border px-2.5 py-1.5 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => bgFileInputRef.current?.click()}
                        className="flex-1 py-1.5 px-2.5 rounded-sam-sm bg-sam-accent text-sam-accent-fg font-medium"
                      >
                        Escolher foto do aparelho
                      </button>
                      {config.background.imageUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            updateBackground({ imageUrl: "", type: "SOLID" })
                          }
                          className="py-1.5 px-2.5 rounded-sam-sm bg-sam-subtle text-sam-ink-secondary"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                    <input
                      ref={bgFileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        handleUploadBgImage(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </div>
                  <SliderRow
                    label="Transparência da imagem"
                    value={Math.round(config.background.imageOpacity * 100)}
                    min={5}
                    max={80}
                    suffix="%"
                    onChange={(v) => updateBackground({ imageOpacity: v / 100 })}
                  />
                  <SliderRow
                    label="Desfoque (para facilitar leitura)"
                    value={config.background.imageBlur}
                    min={0}
                    max={16}
                    suffix="px"
                    onChange={(v) => updateBackground({ imageBlur: v })}
                  />
                </div>
              )}
            </>
          )}

          {/* ============================================================== POSIÇÃO & LAYOUT */}
          {tab === "LAYOUT" && (
            <>
              <div className="space-y-3">
                <SectionTitle title="Posição dos painéis (computador)" />

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Lista de Pastas e Notas
                  </div>
                  <PillGrid<SamPanelSide>
                    value={config.layout.sidebarPosition}
                    onChange={(sidebarPosition) => updateLayout({ sidebarPosition })}
                    options={[
                      { value: "left", label: "Na esquerda" },
                      { value: "right", label: "Na direita" },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Painel do Assistente de IA
                  </div>
                  <PillGrid<SamPanelSide>
                    value={config.layout.aiPanelPosition}
                    onChange={(aiPanelPosition) => updateLayout({ aiPanelPosition })}
                    options={[
                      { value: "left", label: "Na esquerda" },
                      { value: "right", label: "Na direita" },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Barra rápida de ícones
                  </div>
                  <PillGrid<SamRibbonPosition>
                    value={config.layout.ribbonPosition}
                    onChange={(ribbonPosition) => updateLayout({ ribbonPosition })}
                    options={[
                      { value: "left", label: "Esquerda" },
                      { value: "right", label: "Direita" },
                      { value: "top", label: "No topo" },
                      { value: "hidden", label: "Oculta" },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Barra superior da nota
                  </div>
                  <PillGrid<SamBarPosition>
                    value={config.layout.topbarPosition}
                    onChange={(topbarPosition) => updateLayout({ topbarPosition })}
                    options={[
                      { value: "top", label: "No topo" },
                      { value: "bottom", label: "Embaixo" },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Menu do celular (barra mobile)
                  </div>
                  <PillGrid<SamBarPosition>
                    value={config.layout.mobileNavPosition}
                    onChange={(mobileNavPosition) =>
                      updateLayout({ mobileNavPosition })
                    }
                    options={[
                      { value: "bottom", label: "Embaixo (polegar)" },
                      { value: "top", label: "No topo" },
                    ]}
                  />
                </div>
              </div>

              <div className="space-y-3 pt-3 border-t border-sam-border">
                <SectionTitle title="Tamanhos e área de leitura" />
                <SliderRow
                  label="Largura da lista de pastas"
                  value={config.layout.sidebarWidth}
                  min={190}
                  max={360}
                  suffix="px"
                  onChange={(sidebarWidth) => updateLayout({ sidebarWidth })}
                />
                <SliderRow
                  label="Largura do Assistente de IA"
                  value={config.layout.aiPanelWidth}
                  min={300}
                  max={560}
                  suffix="px"
                  onChange={(aiPanelWidth) => updateLayout({ aiPanelWidth })}
                />

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Largura do texto das anotações
                  </div>
                  <PillGrid<SamNoteWidthMode>
                    value={config.layout.noteWidth}
                    onChange={(noteWidth) => updateLayout({ noteWidth })}
                    options={[
                      { value: "NARROW", label: "Livro" },
                      { value: "MEDIUM", label: "Média" },
                      { value: "WIDE", label: "Larga" },
                      { value: "FULL", label: "Tela cheia" },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Alinhamento da nota na tela
                  </div>
                  <PillGrid<SamNoteAlignMode>
                    value={config.layout.noteAlignment}
                    onChange={(noteAlignment) => updateLayout({ noteAlignment })}
                    options={[
                      { value: "CENTER", label: "Centralizada" },
                      { value: "LEFT", label: "À esquerda" },
                    ]}
                  />
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-sam-border">
                <SectionTitle title="Mostrar ou ocultar elementos" />
                <ToggleRow
                  label="Modo Foco (Zen)"
                  hint="Esconde todas as barras para escrever em silêncio"
                  checked={config.layout.zenMode}
                  onChange={(zenMode) => updateLayout({ zenMode })}
                />
                <ToggleRow
                  label="Barra de abas abertas"
                  hint="Estilo navegador no topo da nota"
                  checked={config.layout.showTabBar}
                  onChange={(showTabBar) => updateLayout({ showTabBar })}
                />
                <ToggleRow
                  label="Capa, emoji e botão .md no topo da nota"
                  hint="Desative para deixar a nota bem limpa"
                  checked={config.layout.showPageHeaderExtras}
                  onChange={(showPageHeaderExtras) =>
                    updateLayout({ showPageHeaderExtras })
                  }
                />
                <ToggleRow
                  label="Linha de #tags e apelidos abaixo do título"
                  checked={config.layout.showTagsAndAliases}
                  onChange={(showTagsAndAliases) =>
                    updateLayout({ showTagsAndAliases })
                  }
                />
              </div>
            </>
          )}

          {/* ============================================================== TEXTO & FORMA */}
          {tab === "TYPOGRAPHY" && (
            <>
              <div className="space-y-3">
                <SectionTitle title="Fontes e leitura" />

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Fonte do texto das anotações
                  </div>
                  <PillGrid<SamFontChoice>
                    value={config.typography.bodyFont}
                    onChange={(bodyFont) => updateTypography({ bodyFont })}
                    options={[
                      { value: "SANS", label: "Moderna (Inter)" },
                      { value: "SERIF", label: "Livro (Serif)" },
                      { value: "MONO", label: "Máquina (Mono)" },
                      { value: "SYSTEM", label: "Do sistema" },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Fonte dos títulos
                  </div>
                  <PillGrid<SamHeadingFontChoice>
                    value={config.typography.headingFont}
                    onChange={(headingFont) => updateTypography({ headingFont })}
                    options={[
                      { value: "SERIF", label: "Editorial (Serif)" },
                      { value: "SANS", label: "Limpa (Sans)" },
                      { value: "MONO", label: "Mono" },
                    ]}
                  />
                </div>

                <SliderRow
                  label="Tamanho da letra das notas"
                  value={config.typography.fontSizePx}
                  min={13}
                  max={22}
                  suffix="px"
                  onChange={(fontSizePx) => updateTypography({ fontSizePx })}
                />

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Espaçamento entre linhas
                  </div>
                  <PillGrid<number>
                    value={config.typography.lineHeight}
                    onChange={(lineHeight) => updateTypography({ lineHeight })}
                    options={[
                      { value: 1.4, label: "Compacto" },
                      { value: 1.65, label: "Confortável" },
                      { value: 1.9, label: "Amplo" },
                    ]}
                  />
                </div>
              </div>

              <div className="space-y-3 pt-3 border-t border-sam-border">
                <SectionTitle title="Formas, caixas e balões de diálogo" />

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Cantos de botões, caixas e cartões
                  </div>
                  <PillGrid<SamRadiusStyle>
                    value={config.typography.radiusStyle}
                    onChange={(radiusStyle) => updateTypography({ radiusStyle })}
                    options={[
                      { value: "SHARP", label: "Retos" },
                      { value: "SOFT", label: "Suaves" },
                      { value: "ROUNDED", label: "Redondos" },
                      { value: "PILL", label: "Bem macios" },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Formato dos balões do Assistente de IA
                  </div>
                  <PillGrid<SamChatBubbleStyle>
                    value={config.typography.chatBubbleStyle}
                    onChange={(chatBubbleStyle) =>
                      updateTypography({ chatBubbleStyle })
                    }
                    options={[
                      { value: "CLASSIC", label: "Balão clássico" },
                      { value: "CARD", label: "Cartão reto" },
                      { value: "SOFT", label: "Bolha macia" },
                      { value: "MINIMAL", label: "Sem balão" },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Densidade dos menus
                  </div>
                  <PillGrid<SamDensityMode>
                    value={config.typography.density}
                    onChange={(density) => updateTypography({ density })}
                    options={[
                      { value: "COMPACT", label: "Compacta" },
                      { value: "BALANCED", label: "Equilibrada" },
                      { value: "SPACIOUS", label: "Espaçosa" },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Sombras e profundidade das caixas
                  </div>
                  <PillGrid<SamElevationMode>
                    value={config.typography.elevation}
                    onChange={(elevation) => updateTypography({ elevation })}
                    options={[
                      { value: "FLAT", label: "Plano" },
                      { value: "SUBTLE", label: "Sutil" },
                      { value: "ELEVATED", label: "Elevado" },
                      { value: "GLASS", label: "Vidro" },
                    ]}
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-sam-border space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-sam-ink-muted">
                  Corretor ortográfico (PC)
                </div>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="text-[11px] text-sam-ink-primary font-medium">
                      Sublinhado ortográfico do navegador (PT-BR)
                    </div>
                    <div className="text-[10px] text-sam-ink-muted">
                      Ativa spellcheck nas notas, modo Markdown e Canvas
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={spellcheck.nativeSpellCheck}
                    onChange={(e) =>
                      updateSpellcheck({ nativeSpellCheck: e.target.checked })
                    }
                    className="w-4 h-4 accent-[hsl(var(--sam-accent))] shrink-0"
                  />
                </label>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Autocorreção automática ao digitar
                  </div>
                  <PillGrid<SamAutoCorrectMode>
                    value={spellcheck.autoCorrectMode}
                    onChange={(autoCorrectMode) =>
                      updateSpellcheck({ autoCorrectMode })
                    }
                    options={[
                      { value: "DESKTOP_ONLY", label: "Só no PC" },
                      { value: "ALWAYS", label: "Sempre" },
                      { value: "OFF", label: "Desligado" },
                    ]}
                  />
                  <p className="text-[10px] text-sam-ink-muted leading-snug">
                    No modo “Só no PC”, o celular mantém apenas o corretor nativo do teclado.
                  </p>
                </div>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="text-[11px] text-sam-ink-primary font-medium">
                      Maiúscula automática após ponto final
                    </div>
                    <div className="text-[10px] text-sam-ink-muted">
                      Respeita abreviações comuns (ex., dr., sr., etc.)
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={spellcheck.autoCapitalize}
                    onChange={(e) =>
                      updateSpellcheck({ autoCapitalize: e.target.checked })
                    }
                    className="w-4 h-4 accent-[hsl(var(--sam-accent))] shrink-0"
                  />
                </label>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-sam-ink-secondary">
                    Palavras ignoradas (dicionário pessoal)
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={ignoredWordDraft}
                      onChange={(e) => setIgnoredWordDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddIgnoredWord();
                        }
                      }}
                      placeholder="Ex.: Sobrenome, Sigla, nao..."
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-sam-sm bg-sam-surface border border-sam-border text-[11px] text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                    />
                    <button
                      type="button"
                      onClick={handleAddIgnoredWord}
                      className="px-2.5 py-1.5 rounded-sam-sm bg-sam-accent text-sam-accent-fg text-[11px] font-medium hover:bg-sam-accent-hover shrink-0"
                    >
                      Adicionar
                    </button>
                  </div>
                  {spellcheck.ignoredWords.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {spellcheck.ignoredWords.map((word) => (
                        <span
                          key={word}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sam-surface border border-sam-border text-[10px] text-sam-ink-secondary"
                        >
                          <span>{word}</span>
                          <button
                            type="button"
                            onClick={() =>
                              updateSpellcheck({
                                ignoredWords: spellcheck.ignoredWords.filter(
                                  (w) => w !== word
                                ),
                              })
                            }
                            className="hover:text-sam-danger"
                            aria-label={`Remover ${word}`}
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Rodapé com Restaurar Padrão */}
        <div className="px-4 py-2.5 pb-safe border-t border-sam-border bg-sam-surface flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              resetAppearance();
              setStatusMsg("Aparência restaurada para o padrão!");
              setTimeout(() => setStatusMsg(null), 2000);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-sam-sm text-sam-ink-secondary hover:bg-sam-subtle hover:text-sam-ink-primary"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restaurar padrão
          </button>

          <button
            type="button"
            onClick={() => setCustomizerOpen(false)}
            className="px-4 py-1.5 rounded-sam-sm bg-sam-accent text-sam-accent-fg font-medium hover:bg-sam-accent-hover"
          >
            Pronto
          </button>
        </div>
      </aside>
    </div>
  );
}

function SectionTitle({ title }: { title: string }) {
  return (
    <div className="text-[11px] font-semibold uppercase tracking-wide text-sam-ink-muted">
      {title}
    </div>
  );
}

function ColorGroup({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <SectionTitle title={title} />
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}

function ColorRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-sam-sm bg-sam-surface border border-sam-border/80 hover:border-sam-accent/50 cursor-pointer transition-colors">
      <span className="text-[11px] text-sam-ink-primary truncate">{label}</span>
      <span className="flex items-center gap-2 shrink-0">
        <span className="font-mono text-[10px] text-sam-ink-muted uppercase">
          {value}
        </span>
        <input
          type="color"
          value={value.startsWith("#") && value.length === 7 ? value : "#FAF5ED"}
          onChange={(e) => onChange(e.target.value)}
          className="w-6 h-6 rounded cursor-pointer border border-sam-border bg-transparent p-0"
        />
      </span>
    </label>
  );
}

function PillGrid<T extends string | number>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string }>;
}) {
  return (
    <div
      className={cn(
        "grid gap-1.5",
        options.length === 2
          ? "grid-cols-2"
          : options.length === 3
            ? "grid-cols-3"
            : "grid-cols-2"
      )}
    >
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          onClick={() => onChange(opt.value)}
          className={cn(
            "px-2.5 py-1.5 rounded-sam-sm border text-[11px] transition-colors truncate",
            value === opt.value
              ? "bg-sam-accent text-sam-accent-fg border-sam-accent font-medium"
              : "bg-sam-surface border-sam-border text-sam-ink-secondary hover:text-sam-ink-primary hover:border-sam-borderStrong"
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  suffix = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-sam-ink-secondary">{label}</span>
        <span className="font-mono text-[10px] text-sam-ink-primary font-medium">
          {value}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-sam-accent cursor-pointer"
      />
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-sam-sm bg-sam-surface border border-sam-border/80 cursor-pointer">
      <div className="min-w-0">
        <div className="text-[11px] font-medium text-sam-ink-primary">{label}</div>
        {hint && <div className="text-[10px] text-sam-ink-muted">{hint}</div>}
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-sam-accent shrink-0"
      />
    </label>
  );
}

// Type guard export unused warning suppression
export type { SamAppearanceColors };
