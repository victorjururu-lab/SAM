"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookA, ExternalLink, X } from "lucide-react";
import {
  GLOSSARY_COLOR_STYLES,
  splitTextByGlossary,
  type GlossaryLookupIndex,
  type ResolvedGlossaryEntry,
} from "@/lib/glossary/glossary-matcher";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { cn, sanitizeHrefUrl } from "@/lib/utils/cn";

function isTouchLike(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  );
}

function useGlossaryPopupController() {
  const [hovered, setHovered] = useState<{
    entry: ResolvedGlossaryEntry;
    rect: DOMRect;
  } | null>(null);
  const [mobileModal, setMobileModal] = useState<ResolvedGlossaryEntry | null>(
    null
  );
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!hovered) return;
    const hideNow = () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      setHovered(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hideNow();
    };
    window.addEventListener("scroll", hideNow, { capture: true, passive: true });
    window.addEventListener("resize", hideNow);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", hideNow, { capture: true });
      window.removeEventListener("resize", hideNow);
      window.removeEventListener("keydown", onKey);
    };
  }, [hovered]);

  useEffect(() => {
    if (!mobileModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileModal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileModal]);

  const clearHideTimer = React.useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = React.useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = setTimeout(() => {
      setHovered(null);
    }, 160);
  }, [clearHideTimer]);

  const showHover = React.useCallback((entry: ResolvedGlossaryEntry, el: HTMLElement) => {
    if (isTouchLike()) return;
    clearHideTimer();
    setHovered({ entry, rect: el.getBoundingClientRect() });
  }, [clearHideTimer]);

  const hideHoverSoon = React.useCallback(() => {
    if (isTouchLike()) return;
    scheduleHide();
  }, [scheduleHide]);

  const openMobile = React.useCallback((entry: ResolvedGlossaryEntry) => {
    setMobileModal(entry);
  }, []);

  const actions = useMemo(
    () => ({ showHover, hideHoverSoon, openMobile }),
    [showHover, hideHoverSoon, openMobile]
  );

  return {
    hovered,
    setHovered,
    mobileModal,
    setMobileModal,
    clearHideTimer,
    scheduleHide,
    showHover,
    hideHoverSoon,
    openMobile,
    actions,
  };
}

type GlossarySpanActions = {
  showHover: (entry: ResolvedGlossaryEntry, el: HTMLElement) => void;
  hideHoverSoon: () => void;
  openMobile: (entry: ResolvedGlossaryEntry) => void;
};

function GlossaryTermSpan({
  label,
  matched,
  actions,
}: {
  label: string;
  matched: ResolvedGlossaryEntry;
  actions: GlossarySpanActions;
}) {
  const colors =
    GLOSSARY_COLOR_STYLES[matched.effectiveColor] ??
    GLOSSARY_COLOR_STYLES.violet;

  return (
    <span
      data-glossary-term={matched.entry.term}
      onMouseEnter={(e) => actions.showHover(matched, e.currentTarget)}
      onMouseLeave={actions.hideHoverSoon}
      onPointerDown={(e) => {
        if (isTouchLike()) {
          e.stopPropagation();
        }
      }}
      onClick={(e) => {
        if (isTouchLike()) {
          e.preventDefault();
          e.stopPropagation();
          actions.openMobile(matched);
        }
      }}
      className={cn(
        "underline decoration-dotted decoration-2 underline-offset-2 rounded-[3px] px-0.5 transition-colors cursor-help",
        colors.underline,
        colors.bg
      )}
    >
      {label}
    </span>
  );
}

function GlossaryPopupPortal({
  popup,
}: {
  popup: ReturnType<typeof useGlossaryPopupController>;
}) {
  const openPageInTab = useWorkspaceStore((s) => s.openPageInTab);
  const { hovered, setHovered, mobileModal, setMobileModal } = popup;

  if (typeof document === "undefined") return null;

  const tooltipStyle = (() => {
    if (!hovered || typeof window === "undefined") return undefined;
    const width = Math.min(300, window.innerWidth - 24);
    const left = Math.max(
      12,
      Math.min(hovered.rect.left, window.innerWidth - width - 12)
    );
    const spaceBelow = window.innerHeight - hovered.rect.bottom - 16;
    const spaceAbove = hovered.rect.top - 16;
    const showAbove = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(110, Math.min(320, showAbove ? spaceAbove : spaceBelow));
    return {
      position: "fixed" as const,
      width: `${width}px`,
      maxHeight: `${maxHeight}px`,
      overflowY: "auto" as const,
      left: `${left}px`,
      ...(showAbove
        ? { bottom: `${Math.max(12, window.innerHeight - hovered.rect.top + 8)}px` }
        : { top: `${Math.min(window.innerHeight - 12, hovered.rect.bottom + 8)}px` }),
      zIndex: 9999,
    };
  })();

  return (
    <>
      {hovered &&
        createPortal(
          <div
            data-canvas-ui
            style={tooltipStyle}
            onMouseEnter={popup.clearHideTimer}
            onMouseLeave={popup.scheduleHide}
            className="rounded-sam-lg bg-sam-elevated border border-sam-border shadow-sam-float p-3 space-y-2 text-xs animate-sam-spring-in"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor:
                        GLOSSARY_COLOR_STYLES[hovered.entry.effectiveColor]
                          ?.dot ?? "#8b5cf6",
                    }}
                  />
                  <span className="font-serif font-semibold text-sm text-sam-ink-primary break-words">
                    {hovered.entry.entry.term}
                  </span>
                  {hovered.entry.entry.category && (
                    <span
                      className={cn(
                        "px-1.5 py-0.2 rounded-full text-[9px] font-medium border",
                        GLOSSARY_COLOR_STYLES[hovered.entry.effectiveColor]
                          ?.badge ?? GLOSSARY_COLOR_STYLES.violet.badge
                      )}
                    >
                      {hovered.entry.entry.category}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 text-[10px] text-sam-ink-muted mt-0.5">
                  <BookA className="w-3 h-3 shrink-0" />
                  <span className="truncate">{hovered.entry.glossaryTitle}</span>
                </div>
              </div>
            </div>

            <p className="text-[12px] text-sam-ink-secondary leading-relaxed whitespace-pre-wrap break-words">
              {hovered.entry.entry.definition}
            </p>

            {hovered.entry.entry.aliases &&
              hovered.entry.entry.aliases.length > 0 && (
                <div className="text-[10px] text-sam-ink-muted">
                  Também:{" "}
                  <span className="text-sam-ink-secondary">
                    {hovered.entry.entry.aliases.join(", ")}
                  </span>
                </div>
              )}

            <div className="pt-1.5 border-t border-sam-border/70 flex justify-end">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const targetId = hovered.entry.glossaryPageId;
                  setHovered(null);
                  openPageInTab(targetId, { inNewTab: true });
                }}
                className="inline-flex items-center gap-1 text-[10px] font-medium text-sam-accent hover:underline"
              >
                <ExternalLink className="w-3 h-3" />
                Abrir glossário
              </button>
            </div>
          </div>,
          document.body
        )}

      {mobileModal &&
        createPortal(
          <div
            data-canvas-ui
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-3 bg-black/50 backdrop-blur-[2px]"
            onClick={(e) => {
              e.stopPropagation();
              setMobileModal(null);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-sam-xl bg-sam-elevated border border-sam-border shadow-sam-float p-4 space-y-3 animate-sam-spring-in"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          GLOSSARY_COLOR_STYLES[mobileModal.effectiveColor]
                            ?.dot ?? "#8b5cf6",
                      }}
                    />
                    <h3 className="font-serif text-lg font-bold text-sam-ink-primary break-words">
                      {mobileModal.entry.term}
                    </h3>
                    {mobileModal.entry.category && (
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-full text-[10px] font-medium border",
                          GLOSSARY_COLOR_STYLES[mobileModal.effectiveColor]
                            ?.badge ?? GLOSSARY_COLOR_STYLES.violet.badge
                        )}
                      >
                        {mobileModal.entry.category}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 text-[11px] text-sam-ink-muted">
                    <BookA className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{mobileModal.glossaryTitle}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileModal(null)}
                  className="p-1.5 rounded-full hover:bg-sam-subtle text-sam-ink-muted"
                  aria-label="Fechar significado"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-sm text-sam-ink-secondary leading-relaxed whitespace-pre-wrap break-words max-h-[50dvh] overflow-y-auto">
                {mobileModal.entry.definition}
              </p>

              {mobileModal.entry.aliases &&
                mobileModal.entry.aliases.length > 0 && (
                  <div className="text-xs text-sam-ink-muted pt-1 border-t border-sam-border/60">
                    Variações:{" "}
                    <span className="text-sam-ink-secondary">
                      {mobileModal.entry.aliases.join(", ")}
                    </span>
                  </div>
                )}

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const targetId = mobileModal.glossaryPageId;
                    setMobileModal(null);
                    openPageInTab(targetId, { inNewTab: true });
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-sam-md bg-sam-surface border border-sam-border text-xs font-medium text-sam-ink-primary hover:border-sam-accent/50"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir glossário
                </button>
                <button
                  type="button"
                  onClick={() => setMobileModal(null)}
                  className="px-4 py-2 rounded-sam-md bg-sam-accent text-sam-accent-fg text-xs font-semibold"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

/**
 * Texto simples enriquecido com termos do glossário destacados (usado no Canvas e prévias).
 */
export function GlossaryHighlightedText({
  text,
  lookup,
  className,
}: {
  text: string;
  lookup: GlossaryLookupIndex;
  className?: string;
}) {
  const popup = useGlossaryPopupController();
  const segments = useMemo(() => splitTextByGlossary(text, lookup), [text, lookup]);

  if (!lookup.regex || (segments.length === 1 && !segments[0].match)) {
    return <span className={className}>{text}</span>;
  }

  return (
    <>
      <span className={className}>
        {segments.map((seg, i) =>
          seg.match ? (
            <GlossaryTermSpan
              key={`${seg.match.entry.id}-${i}`}
              label={seg.text}
              matched={seg.match}
              actions={popup.actions}
            />
          ) : (
            <React.Fragment key={i}>{seg.text}</React.Fragment>
          )
        )}
      </span>
      <GlossaryPopupPortal popup={popup} />
    </>
  );
}

function parseSafeInlineStyle(styleAttr: string | null): React.CSSProperties | undefined {
  if (!styleAttr) return undefined;
  const allowed = new Map<string, keyof React.CSSProperties>([
    ["color", "color"],
    ["background-color", "backgroundColor"],
    ["font-weight", "fontWeight"],
    ["font-style", "fontStyle"],
    ["text-decoration", "textDecoration"],
    ["vertical-align", "verticalAlign"],
    ["top", "top"],
    ["left", "left"],
    ["right", "right"],
    ["height", "height"],
    ["width", "width"],
    ["margin-right", "marginRight"],
    ["margin-left", "marginLeft"],
    ["border-bottom-width", "borderBottomWidth"],
  ]);
  const out: Record<string, string> = {};
  for (const part of styleAttr.split(";")) {
    const colonIdx = part.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = part.slice(0, colonIdx).trim().toLowerCase();
    const value = part.slice(colonIdx + 1).trim();
    const mapped = allowed.get(key);
    if (!mapped || !value || /url\s*\(|expression\s*\(/i.test(value)) continue;
    out[mapped] = value;
  }
  return Object.keys(out).length > 0 ? (out as React.CSSProperties) : undefined;
}

function renderDomNodeWithGlossary(
  node: ChildNode,
  lookup: GlossaryLookupIndex,
  actions: GlossarySpanActions,
  keyPrefix: string,
  skipHighlight = false,
  isLastSibling = false
): React.ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.nodeValue ?? "";
    if (!text || skipHighlight || !lookup.regex) return text;
    const segs = splitTextByGlossary(text, lookup);
    if (segs.length === 1 && !segs[0].match) return text;
    return segs.map((seg, idx) =>
      seg.match ? (
        <GlossaryTermSpan
          key={`${keyPrefix}-${idx}`}
          label={seg.text}
          matched={seg.match}
          actions={actions}
        />
      ) : (
        <React.Fragment key={`${keyPrefix}-${idx}`}>{seg.text}</React.Fragment>
      )
    );
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === "br") return <br key={keyPrefix} />;

  const nextSkip =
    skipHighlight ||
    tag === "code" ||
    tag === "a" ||
    el.classList.contains("sam-inline-math") ||
    el.hasAttribute("data-wiki-page") ||
    el.hasAttribute("data-mention-page") ||
    el.hasAttribute("data-wiki-create");

  const childNodes = Array.from(el.childNodes);
  const children = childNodes.map((child, idx) =>
    renderDomNodeWithGlossary(
      child,
      lookup,
      actions,
      `${keyPrefix}-${idx}`,
      nextSkip,
      idx === childNodes.length - 1
    )
  );
  const inlineStyle = parseSafeInlineStyle(el.getAttribute("style"));

  if (tag === "b" || tag === "strong") return <strong key={keyPrefix} style={inlineStyle}>{children}</strong>;
  if (tag === "i" || tag === "em") return <em key={keyPrefix} style={inlineStyle}>{children}</em>;
  if (tag === "u") return <u key={keyPrefix} style={inlineStyle}>{children}</u>;
  if (tag === "s" || tag === "del" || tag === "strike")
    return <s key={keyPrefix} style={inlineStyle}>{children}</s>;
  if (tag === "mark")
    return (
      <mark
        key={keyPrefix}
        className={el.className || undefined}
        style={inlineStyle}
        data-comment-anchor={el.getAttribute("data-comment-anchor") ?? undefined}
      >
        {children}
      </mark>
    );
  if (tag === "code")
    return (
      <code
        key={keyPrefix}
        className={el.className || "px-1 py-0.5 rounded bg-sam-subtle font-mono text-[0.9em]"}
        style={inlineStyle}
      >
        {children}
      </code>
    );
  if (tag === "font") {
    const color = el.getAttribute("color") ?? undefined;
    return (
      <span
        key={keyPrefix}
        style={{ ...inlineStyle, ...(color ? { color } : {}) }}
      >
        {children}
      </span>
    );
  }

  if (tag === "a") {
    const href = el.getAttribute("href");
    const wikiPage = el.getAttribute("data-wiki-page");
    const mentionPage = el.getAttribute("data-mention-page");
    const wikiCreate = el.getAttribute("data-wiki-create");
    const wikiTitle = el.getAttribute("data-wiki-title");
    return (
      <a
        key={keyPrefix}
        href={href ? sanitizeHrefUrl(href) : "#"}
        target={el.getAttribute("target") ?? undefined}
        rel={el.getAttribute("rel") ?? undefined}
        data-wiki-page={wikiPage ?? undefined}
        data-mention-page={mentionPage ?? undefined}
        data-wiki-create={wikiCreate ?? undefined}
        data-wiki-title={wikiTitle ?? undefined}
        className={el.className || undefined}
        style={inlineStyle}
      >
        {children}
      </a>
    );
  }

  if (tag === "span") {
    return (
      <span
        key={keyPrefix}
        className={el.className || undefined}
        style={inlineStyle}
        data-wiki-page={el.getAttribute("data-wiki-page") ?? undefined}
        data-mention-page={el.getAttribute("data-mention-page") ?? undefined}
        data-wiki-create={el.getAttribute("data-wiki-create") ?? undefined}
        data-wiki-title={el.getAttribute("data-wiki-title") ?? undefined}
        data-mention-user={el.getAttribute("data-mention-user") ?? undefined}
        data-mention-date={el.getAttribute("data-mention-date") ?? undefined}
        data-math={el.getAttribute("data-math") ?? undefined}
        data-comment-anchor={el.getAttribute("data-comment-anchor") ?? undefined}
      >
        {children}
      </span>
    );
  }

  if (tag === "div" || tag === "p") {
    return (
      <React.Fragment key={keyPrefix}>
        {children}
        {!isLastSibling && <br />}
      </React.Fragment>
    );
  }

  return <React.Fragment key={keyPrefix}>{children}</React.Fragment>;
}

/**
 * Renderiza HTML inline sanitizado de um bloco do editor com termos do glossário
 * sublinhados (sem alterar o HTML salvo no banco de dados).
 */
export function GlossaryHtmlViewer({
  html,
  lookup,
  className,
  onClick,
  onMouseDown,
}: {
  html: string;
  lookup: GlossaryLookupIndex;
  className?: string;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
  onMouseDown?: React.MouseEventHandler<HTMLDivElement>;
}) {
  const popup = useGlossaryPopupController();

  const rendered = useMemo(() => {
    if (typeof window === "undefined" || typeof DOMParser === "undefined") {
      return html.replace(/<[^>]+>/g, "");
    }
    const doc = new DOMParser().parseFromString(html, "text/html");
    const topNodes = Array.from(doc.body.childNodes);
    return topNodes.map((child, idx) =>
      renderDomNodeWithGlossary(
        child,
        lookup,
        popup.actions,
        `g${idx}`,
        false,
        idx === topNodes.length - 1
      )
    );
  }, [html, lookup, popup.actions]);

  return (
    <>
      <div
        onClick={onClick}
        onMouseDown={onMouseDown}
        className={className}
      >
        {rendered}
      </div>
      <GlossaryPopupPortal popup={popup} />
    </>
  );
}
