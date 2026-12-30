"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Image as ImageIcon,
  Link2,
  Maximize2,
  Minimize2,
  MoveVertical,
  Palette,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import type { SamPage } from "@/types/workspace";
import { uploadSamFile } from "@/lib/upload/upload-media";
import { useResolvedMediaUrl } from "@/lib/storage/local-media-store";
import { cn, sanitizeHrefUrl } from "@/lib/utils/cn";

const COVER_GRADIENTS = [
  {
    name: "Carmesim SAM",
    value: "linear-gradient(135deg, #1b1817 0%, #6e221e 65%, #a82d26 100%)",
  },
  {
    name: "Pergaminho Dourado",
    value: "linear-gradient(135deg, #3f2e21 0%, #8c5a3c 55%, #d6b892 100%)",
  },
  {
    name: "Oceano Profundo",
    value: "linear-gradient(135deg, #0f172a 0%, #1e3a5f 55%, #0f766e 100%)",
  },
  {
    name: "Floresta Noturna",
    value: "linear-gradient(135deg, #052e16 0%, #166534 55%, #1e293b 100%)",
  },
  {
    name: "Crepúsculo Violeta",
    value: "linear-gradient(135deg, #1e1b4b 0%, #5b21b6 55%, #be185d 100%)",
  },
  {
    name: "Ardósia Minimalista",
    value: "linear-gradient(135deg, #18181b 0%, #3f3f46 60%, #52525b 100%)",
  },
];

const COVER_SOLID_COLORS = [
  "#1c1917",
  "#7f1d1d",
  "#1e293b",
  "#134e4a",
  "#312e81",
  "#4c1d95",
  "#78350f",
  "#365314",
];

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let cur = el?.parentElement ?? null;
  while (cur) {
    const style = window.getComputedStyle(cur);
    if (
      (style.overflowY === "auto" || style.overflowY === "scroll") &&
      cur.clientHeight > 0
    ) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

function getCroppedCoverHeight(): number {
  if (typeof window === "undefined") return 224;
  const w = window.innerWidth;
  if (w < 640) return 176; // h-44
  if (w < 768) return 208; // h-52
  return 224; // h-56
}

interface PageCoverHeaderProps {
  page: SamPage;
  readOnly: boolean;
  /** Abre o seletor de capa automaticamente (ex: ao clicar em "+ Capa") */
  initialPickerOpen?: boolean;
  onPickerOpened?: () => void;
}

export function PageCoverHeader({
  page,
  readOnly,
  initialPickerOpen = false,
  onPickerOpened,
}: PageCoverHeaderProps) {
  const { updatePage, showToast } = useWorkspaceStore();

  const coverRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastAutoScrolledKeyRef = useRef<string | null>(null);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<"PHOTO" | "GRADIENT" | "COLOR">("PHOTO");
  const [urlDraft, setUrlDraft] = useState("");
  const [uploading, setUploading] = useState(false);

  const [isRepositioning, setIsRepositioning] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [draftPosY, setDraftPosY] = useState<number>(page.coverPositionY ?? 50);
  const [extraScrollablePx, setExtraScrollablePx] = useState(0);
  const [isFullCoverExpanded, setIsFullCoverExpanded] = useState(false);
  const resolvedCoverImg = useResolvedMediaUrl(
    page.coverType === "IMAGE" ? page.coverValue : null
  );
  const activeDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setPickerOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickerOpen]);

  const isImage = page.coverType === "IMAGE";
  const coverSizeMode: "CROPPED" | "FULL" =
    isImage && page.coverSizeMode === "FULL" ? "FULL" : "CROPPED";
  const isFullSizeMode = isImage && coverSizeMode === "FULL";

  const alignScrollToCroppedPreview = useCallback(
    (force = false) => {
      if (!isFullSizeMode) return;
      const coverEl = coverRef.current;
      const imgEl = imgRef.current;
      if (!coverEl || !imgEl || !imgEl.complete || imgEl.naturalHeight === 0) {
        return;
      }
      const scrollParent = findScrollParent(coverEl);
      if (!scrollParent) return;

      const fullH = coverEl.getBoundingClientRect().height;
      const croppedH = getCroppedCoverHeight();
      const targetOffset = Math.max(0, Math.round(fullH - croppedH));
      setExtraScrollablePx(targetOffset);

      const scrollKey = `${page.id}::${page.coverValue ?? ""}::${coverSizeMode}`;
      if (!force && lastAutoScrolledKeyRef.current === scrollKey) return;
      if (fullH <= 40) return;

      lastAutoScrolledKeyRef.current = scrollKey;
      if (targetOffset > 8) {
        scrollParent.scrollTop = targetOffset;
        setIsFullCoverExpanded(false);
      } else {
        setIsFullCoverExpanded(true);
      }
    },
    [coverSizeMode, isFullSizeMode, page.coverValue, page.id]
  );

  // Ao abrir uma nota com capa em "Tamanho real", começa posicionada na faixa cortada;
  // rolar para cima expande e revela a imagem inteira naturalmente!
  useEffect(() => {
    if (!isFullSizeMode) {
      setExtraScrollablePx(0);
      setIsFullCoverExpanded(false);
      lastAutoScrolledKeyRef.current = null;
      return;
    }

    const raf = window.requestAnimationFrame(() => {
      alignScrollToCroppedPreview(false);
    });

    const scrollParent = findScrollParent(coverRef.current);
    if (!scrollParent) {
      return () => window.cancelAnimationFrame(raf);
    }

    const onScroll = () => {
      const coverEl = coverRef.current;
      if (!coverEl) return;
      const fullH = coverEl.getBoundingClientRect().height;
      const croppedH = getCroppedCoverHeight();
      const targetOffset = Math.max(0, Math.round(fullH - croppedH));
      setExtraScrollablePx(targetOffset);
      setIsFullCoverExpanded(
        targetOffset <= 8 || scrollParent.scrollTop < Math.max(24, targetOffset * 0.35)
      );
    };

    const onResize = () => {
      const coverEl = coverRef.current;
      if (!coverEl) return;
      const fullH = coverEl.getBoundingClientRect().height;
      const croppedH = getCroppedCoverHeight();
      setExtraScrollablePx(Math.max(0, Math.round(fullH - croppedH)));
    };

    scrollParent.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      window.cancelAnimationFrame(raf);
      scrollParent.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, [alignScrollToCroppedPreview, isFullSizeMode, resolvedCoverImg]);

  useEffect(() => {
    setDraftPosY(page.coverPositionY ?? 50);
  }, [page.coverPositionY, page.id]);

  useEffect(() => {
    if (initialPickerOpen) {
      setPickerOpen(true);
      setPickerTab("PHOTO");
      onPickerOpened?.();
    }
  }, [initialPickerOpen, onPickerOpened]);

  // Atalhos de teclado durante o reposicionamento (Enter salva, Esc cancela)
  useEffect(() => {
    if (!isRepositioning) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setDraftPosY(page.coverPositionY ?? 50);
        setIsRepositioning(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        updatePage(page.id, { coverPositionY: Math.round(draftPosY) });
        setIsRepositioning(false);
        showToast("Posição da capa salva!");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draftPosY, isRepositioning, page.coverPositionY, page.id, showToast, updatePage]);

  if (page.coverType === "NONE" || !page.coverValue) return null;

  const safeImageUrl = isImage ? sanitizeHrefUrl(resolvedCoverImg) : "";
  const effectivePosY = isRepositioning ? draftPosY : page.coverPositionY ?? 50;

  const handleSetCoverSizeMode = (nextMode: "CROPPED" | "FULL") => {
    if (readOnly || !isImage) return;
    setIsRepositioning(false);
    lastAutoScrolledKeyRef.current = null;
    updatePage(page.id, { coverSizeMode: nextMode });
    if (nextMode === "FULL") {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          alignScrollToCroppedPreview(true);
        });
      });
      showToast("Capa em tamanho real! Role para cima para expandir a imagem inteira.");
    } else {
      const scrollParent = findScrollParent(coverRef.current);
      if (scrollParent) scrollParent.scrollTo({ top: 0, behavior: "smooth" });
      showToast("Capa ajustada no modo cortado padrão.");
    }
  };

  const handleUploadCoverFile = async (file: File) => {
    if (readOnly) return;
    setUploading(true);
    showToast(`Enviando capa "${file.name}"...`);
    try {
      const uploaded = await uploadSamFile(file);
      if (!uploaded.ok) {
        showToast(uploaded.error);
        return;
      }
      const nextMode = page.coverSizeMode ?? "CROPPED";
      lastAutoScrolledKeyRef.current = null;
      updatePage(page.id, {
        coverType: "IMAGE",
        coverValue: uploaded.url,
        coverPositionY: 50,
        coverSizeMode: nextMode,
      });
      setDraftPosY(50);
      setPickerOpen(false);
      if (nextMode === "FULL") {
        setIsRepositioning(false);
        showToast("Capa em tamanho real aplicada! Role para cima para ver inteira.");
      } else {
        setIsRepositioning(true);
        showToast("Capa aplicada! Arraste a foto para ajustar a posição.");
      }
    } finally {
      setUploading(false);
    }
  };

  const handleApplyUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const safe = sanitizeHrefUrl(urlDraft);
    if (safe === "#") {
      showToast("Informe um endereço de imagem válido (https://...).");
      return;
    }
    const nextMode = page.coverSizeMode ?? "CROPPED";
    lastAutoScrolledKeyRef.current = null;
    updatePage(page.id, {
      coverType: "IMAGE",
      coverValue: safe,
      coverPositionY: 50,
      coverSizeMode: nextMode,
    });
    setDraftPosY(50);
    setUrlDraft("");
    setPickerOpen(false);
    if (nextMode === "FULL") {
      setIsRepositioning(false);
      showToast("Capa em tamanho real aplicada! Role para cima para ver inteira.");
    } else {
      setIsRepositioning(true);
      showToast("Capa aplicada! Arraste a foto para ajustar o enquadramento.");
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isRepositioning || !isImage || readOnly) return;
    if ((e.target as HTMLElement).closest("[data-cover-ui]")) return;
    e.preventDefault();
    e.stopPropagation();

    const container = coverRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const startY = e.clientY;
    const startPos = draftPosY;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignora */
    }
    setIsDragging(true);

    const onMove = (ev: PointerEvent) => {
      // Arrastar para baixo puxa a parte superior da foto para dentro do quadro (diminui Y%)
      const deltaY = ev.clientY - startY;
      const sensitivity = 115 / Math.max(120, rect.height);
      const next = Math.max(0, Math.min(100, startPos - deltaY * sensitivity));
      setDraftPosY(next);
    };

    activeDragCleanupRef.current?.();
    const onUp = () => {
      setIsDragging(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (activeDragCleanupRef.current === onUp) {
        activeDragCleanupRef.current = null;
      }
    };

    activeDragCleanupRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleSavePosition = () => {
    updatePage(page.id, { coverPositionY: Math.round(draftPosY) });
    setIsRepositioning(false);
    showToast("Posição da capa salva!");
  };

  const handleCancelPosition = () => {
    setDraftPosY(page.coverPositionY ?? 50);
    setIsRepositioning(false);
  };

  return (
    <div
      ref={coverRef}
      onPointerDown={handlePointerDown}
      onDragOver={(e) => {
        if (!readOnly && e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        if (readOnly) return;
        const file = Array.from(e.dataTransfer?.files ?? []).find((f) =>
          f.type.startsWith("image/")
        );
        if (!file) return;
        e.preventDefault();
        e.stopPropagation();
        void handleUploadCoverFile(file);
      }}
      className={cn(
        "group/cover relative w-full overflow-hidden border-b border-sam-border select-none",
        isFullSizeMode ? "min-h-44 sm:min-h-52 md:min-h-56" : "h-44 sm:h-52 md:h-56",
        isRepositioning && isImage && !isFullSizeMode
          ? isDragging
            ? "cursor-grabbing touch-none ring-2 ring-inset ring-sam-accent"
            : "cursor-grab touch-none ring-2 ring-inset ring-sam-accent/70"
          : ""
      )}
      style={
        page.coverType === "GRADIENT"
          ? { background: page.coverValue }
          : page.coverType === "COLOR"
            ? { backgroundColor: page.coverValue }
            : undefined
      }
    >
      {isImage && safeImageUrl !== "#" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          src={safeImageUrl}
          alt="Capa da nota"
          draggable={false}
          onLoad={() => {
            if (isFullSizeMode) {
              window.requestAnimationFrame(() => alignScrollToCroppedPreview(false));
            }
          }}
          style={isFullSizeMode ? undefined : { objectPosition: `center ${effectivePosY}%` }}
          className={cn(
            "w-full pointer-events-none select-none",
            isFullSizeMode ? "h-auto block" : "h-full object-cover"
          )}
        />
      )}

      {/* Botão sutil para expandir/recolher a capa em tamanho real (além do scroll natural para cima) */}
      {isFullSizeMode && extraScrollablePx > 20 && (
        <button
          type="button"
          data-cover-ui
          onClick={() => {
            const scrollParent = findScrollParent(coverRef.current);
            if (!scrollParent) return;
            scrollParent.scrollTo({
              top: isFullCoverExpanded ? extraScrollablePx : 0,
              behavior: "smooth",
            });
          }}
          className="absolute bottom-3 left-3 z-20 px-2.5 py-1 rounded-sam-sm bg-black/55 hover:bg-black/75 backdrop-blur-md text-white/95 text-[11px] font-medium shadow-sm flex items-center gap-1.5 opacity-85 md:opacity-0 md:group-hover/cover:opacity-100 transition-opacity"
          title={
            isFullCoverExpanded
              ? "Rolar de volta para o início da nota"
              : "Rolar para cima para ver a imagem de capa inteira"
          }
        >
          {isFullCoverExpanded ? (
            <>
              <ArrowDown className="w-3.5 h-3.5" />
              <span>Voltar para a nota</span>
            </>
          ) : (
            <>
              <ArrowUp className="w-3.5 h-3.5" />
              <span>Ver capa inteira</span>
            </>
          )}
        </button>
      )}

      {/* Instrução central suave durante o reposicionamento */}
      {isRepositioning && isImage && !isDragging && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
          <div className="px-3.5 py-1.5 rounded-full bg-black/70 backdrop-blur-md text-white text-xs font-medium flex items-center gap-1.5 shadow-lg">
            <MoveVertical className="w-3.5 h-3.5" />
            <span>Arraste a foto para cima ou para baixo para enquadrar</span>
          </div>
        </div>
      )}

      {/* Controles flutuantes da Capa (Trocar / Reposicionar / Salvar / Remover) */}
      {!readOnly && (
        <div
          data-cover-ui
          className={cn(
            "absolute bottom-3 right-3 z-20 flex items-center gap-1.5 transition-opacity",
            isRepositioning || pickerOpen
              ? "opacity-100"
              : "opacity-90 md:opacity-0 md:group-hover/cover:opacity-100"
          )}
        >
          {isRepositioning ? (
            <>
              <span className="hidden sm:inline-flex items-center px-2 py-1 rounded-sam-sm bg-black/65 backdrop-blur-md text-white/90 text-[11px] font-mono">
                {Math.round(draftPosY)}%
              </span>
              <button
                type="button"
                onClick={handleSavePosition}
                className="px-3 py-1.5 rounded-sam-sm bg-sam-accent text-sam-accent-fg text-xs font-medium shadow-md hover:bg-sam-accent-hover flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                Salvar posição
              </button>
              <button
                type="button"
                onClick={handleCancelPosition}
                className="px-2.5 py-1.5 rounded-sam-sm bg-sam-elevated/95 border border-sam-border text-sam-ink-primary text-xs font-medium shadow-md hover:bg-sam-subtle flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                Cancelar
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setPickerOpen((v) => !v)}
                className="px-2.5 py-1 rounded-sam-sm bg-sam-elevated/90 backdrop-blur-md border border-sam-border text-sam-ink-primary hover:bg-sam-elevated text-[11px] font-medium shadow-sm flex items-center gap-1.5 transition-colors"
              >
                <ImageIcon className="w-3.5 h-3.5 text-sam-accent" />
                <span>Trocar capa</span>
              </button>

              {isImage && (
                <button
                  type="button"
                  onClick={() =>
                    handleSetCoverSizeMode(isFullSizeMode ? "CROPPED" : "FULL")
                  }
                  className="px-2.5 py-1 rounded-sam-sm bg-sam-elevated/90 backdrop-blur-md border border-sam-border text-sam-ink-primary hover:bg-sam-elevated text-[11px] font-medium shadow-sm flex items-center gap-1.5 transition-colors"
                  title={
                    isFullSizeMode
                      ? "Voltar ao modo cortado com altura fixa"
                      : "Mostrar imagem em tamanho real (expande ao rolar para cima)"
                  }
                >
                  {isFullSizeMode ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5 text-sam-accent" />
                      <span>Cortada</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3.5 h-3.5 text-sam-accent" />
                      <span>Tamanho real</span>
                    </>
                  )}
                </button>
              )}

              {isImage && !isFullSizeMode && (
                <button
                  type="button"
                  onClick={() => {
                    setPickerOpen(false);
                    setDraftPosY(page.coverPositionY ?? 50);
                    setIsRepositioning(true);
                  }}
                  className="px-2.5 py-1 rounded-sam-sm bg-sam-elevated/90 backdrop-blur-md border border-sam-border text-sam-ink-primary hover:bg-sam-elevated text-[11px] font-medium shadow-sm flex items-center gap-1.5 transition-colors"
                >
                  <MoveVertical className="w-3.5 h-3.5 text-sam-accent" />
                  <span>Reposicionar</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setPickerOpen(false);
                  setIsRepositioning(false);
                  updatePage(page.id, { coverType: "NONE", coverValue: null });
                }}
                title="Remover capa"
                className="p-1.5 rounded-sam-sm bg-sam-elevated/90 backdrop-blur-md border border-sam-border text-sam-ink-muted hover:text-sam-danger hover:bg-sam-elevated shadow-sm transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      )}

      {/* Popover de Escolha de Capa (Foto do Aparelho / Link / Gradientes / Cores) */}
      {pickerOpen && !readOnly && (
        <>
          <div
            data-cover-ui
            className="fixed inset-0 z-30"
            onClick={() => setPickerOpen(false)}
          />
          <div
            data-cover-ui
            className="fixed right-4 top-28 sm:top-36 z-40 w-80 max-w-[calc(100vw-32px)] max-h-[calc(100dvh-140px)] overflow-y-auto rounded-sam-xl bg-sam-elevated border border-sam-border shadow-sam-float animate-sam-spring-in text-xs"
          >
            <div className="px-3 py-2 border-b border-sam-border bg-sam-surface flex items-center justify-between">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "PHOTO", label: "Foto", icon: <Upload className="w-3 h-3" /> },
                    { id: "GRADIENT", label: "Gradientes", icon: <Palette className="w-3 h-3" /> },
                    { id: "COLOR", label: "Cores", icon: <ImageIcon className="w-3 h-3" /> },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPickerTab(t.id)}
                    className={cn(
                      "px-2.5 py-1 rounded-sam-sm font-medium flex items-center gap-1 transition-colors",
                      pickerTab === t.id
                        ? "bg-sam-accent text-sam-accent-fg"
                        : "text-sam-ink-secondary hover:bg-sam-subtle"
                    )}
                  >
                    {t.icon}
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-3 space-y-3">
              {pickerTab === "PHOTO" && (
                <>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-2.5 px-3 rounded-sam-md bg-sam-accent text-sam-accent-fg font-medium hover:bg-sam-accent-hover flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    <span>
                      {uploading
                        ? "Enviando foto..."
                        : "Escolher foto do aparelho"}
                    </span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void handleUploadCoverFile(file);
                    }}
                  />

                  <form onSubmit={handleApplyUrl} className="space-y-1.5">
                    <label className="text-[11px] text-sam-ink-muted flex items-center gap-1">
                      <Link2 className="w-3 h-3" />
                      Ou cole o link de uma imagem
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="url"
                        value={urlDraft}
                        onChange={(e) => setUrlDraft(e.target.value)}
                        placeholder="https://..."
                        className="flex-1 bg-sam-surface border border-sam-border rounded-sam-sm px-2.5 py-1.5 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                      />
                      <button
                        type="submit"
                        disabled={!urlDraft.trim()}
                        className="px-2.5 py-1.5 rounded-sam-sm bg-sam-surface border border-sam-border hover:border-sam-accent text-sam-ink-primary font-medium disabled:opacity-45"
                      >
                        Aplicar
                      </button>
                    </div>
                  </form>

                  {/* Escolha do modo de exibição da capa: Cortada vs Tamanho real */}
                  <div className="space-y-1.5 pt-1 border-t border-sam-border/70">
                    <div className="text-[11px] font-medium text-sam-ink-secondary">
                      Exibição da imagem de capa
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (isImage) {
                            handleSetCoverSizeMode("CROPPED");
                          } else {
                            updatePage(page.id, { coverSizeMode: "CROPPED" });
                          }
                        }}
                        className={cn(
                          "px-2.5 py-2 rounded-sam-md border text-left transition-colors",
                          (page.coverSizeMode ?? "CROPPED") === "CROPPED"
                            ? "border-sam-accent bg-sam-accent-soft/50 text-sam-ink-primary"
                            : "border-sam-border bg-sam-surface text-sam-ink-secondary hover:bg-sam-subtle"
                        )}
                      >
                        <div className="flex items-center gap-1 font-semibold text-[11px]">
                          <Minimize2 className="w-3 h-3 text-sam-accent shrink-0" />
                          <span>Cortada</span>
                        </div>
                        <div className="text-[10px] text-sam-ink-muted leading-tight mt-0.5">
                          Altura fixa com arraste
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isImage) {
                            handleSetCoverSizeMode("FULL");
                          } else {
                            updatePage(page.id, { coverSizeMode: "FULL" });
                          }
                        }}
                        className={cn(
                          "px-2.5 py-2 rounded-sam-md border text-left transition-colors",
                          page.coverSizeMode === "FULL"
                            ? "border-sam-accent bg-sam-accent-soft/50 text-sam-ink-primary"
                            : "border-sam-border bg-sam-surface text-sam-ink-secondary hover:bg-sam-subtle"
                        )}
                      >
                        <div className="flex items-center gap-1 font-semibold text-[11px]">
                          <Maximize2 className="w-3 h-3 text-sam-accent shrink-0" />
                          <span>Tamanho real</span>
                        </div>
                        <div className="text-[10px] text-sam-ink-muted leading-tight mt-0.5">
                          Expande ao rolar p/ cima
                        </div>
                      </button>
                    </div>
                  </div>

                  <p className="text-[10px] text-sam-ink-muted leading-snug">
                    {page.coverSizeMode === "FULL"
                      ? "No modo Tamanho real, a nota abre mostrando a capa cortada — role para cima para revelar a foto completa."
                      : "No modo Cortada, você pode arrastar a foto para cima ou para baixo para escolher o enquadramento."}
                  </p>
                </>
              )}

              {pickerTab === "GRADIENT" && (
                <div className="grid grid-cols-2 gap-2">
                  {COVER_GRADIENTS.map((g) => (
                    <button
                      key={g.name}
                      type="button"
                      onClick={() => {
                        updatePage(page.id, {
                          coverType: "GRADIENT",
                          coverValue: g.value,
                        });
                        const scrollParent = findScrollParent(coverRef.current);
                        if (scrollParent) scrollParent.scrollTop = 0;
                        setIsRepositioning(false);
                        setPickerOpen(false);
                      }}
                      className="group text-left space-y-1"
                    >
                      <div
                        style={{ background: g.value }}
                        className="h-12 w-full rounded-sam-md border border-white/15 group-hover:scale-[1.02] transition-transform"
                      />
                      <div className="text-[10px] text-sam-ink-secondary truncate">
                        {g.name}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {pickerTab === "COLOR" && (
                <div className="grid grid-cols-4 gap-2">
                  {COVER_SOLID_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => {
                        updatePage(page.id, {
                          coverType: "COLOR",
                          coverValue: hex,
                        });
                        const scrollParent = findScrollParent(coverRef.current);
                        if (scrollParent) scrollParent.scrollTop = 0;
                        setIsRepositioning(false);
                        setPickerOpen(false);
                      }}
                      style={{ backgroundColor: hex }}
                      className="h-10 rounded-sam-md border border-white/20 hover:scale-105 transition-transform"
                      title={hex}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
