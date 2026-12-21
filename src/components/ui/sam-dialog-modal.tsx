"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, HelpCircle, X } from "lucide-react";
import { useDialogStore } from "@/stores/dialog-store";
import { cn } from "@/lib/utils/cn";

export function SamDialogModal() {
  const { active, closeConfirm, closePrompt } = useDialogStore();
  const [inputValue, setInputValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!active) return;
    if (active.kind === "PROMPT") {
      setInputValue(active.options.defaultValue ?? "");
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    } else {
      requestAnimationFrame(() => {
        confirmBtnRef.current?.focus();
      });
    }
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (active.kind === "CONFIRM") closeConfirm(false);
        else closePrompt(null);
      } else if (e.key === "Tab" && formRef.current) {
        const focusables = Array.from(
          formRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const cur = document.activeElement as HTMLElement | null;
        if (e.shiftKey && (cur === first || !formRef.current.contains(cur))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (cur === last || !formRef.current.contains(cur))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, closeConfirm, closePrompt]);

  if (!active) return null;

  const isConfirm = active.kind === "CONFIRM";
  const isDanger = isConfirm && Boolean(active.options.danger);

  const handleCancel = () => {
    if (isConfirm) closeConfirm(false);
    else closePrompt(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isConfirm) closeConfirm(true);
    else closePrompt(inputValue);
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={handleCancel}
      role="dialog"
      aria-modal="true"
    >
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-sam-xl bg-sam-elevated border border-sam-border shadow-sam-float overflow-hidden animate-sam-spring-in text-xs"
      >
        <div className="px-4 py-3 border-b border-sam-border bg-sam-surface/70 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {isDanger ? (
              <AlertTriangle className="w-4 h-4 text-sam-danger shrink-0" />
            ) : (
              <HelpCircle className="w-4 h-4 text-sam-accent shrink-0" />
            )}
            <h3 className="text-sm font-semibold text-sam-ink-primary truncate">
              {active.options.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="p-1 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {active.options.message && (
            <p className="text-xs text-sam-ink-secondary leading-relaxed">
              {active.options.message}
            </p>
          )}

          {active.kind === "PROMPT" && (
            <input
              ref={inputRef}
              type={active.options.inputType ?? "text"}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={active.options.placeholder ?? "Digite aqui..."}
              className="w-full rounded-sam-md bg-sam-surface border border-sam-border px-3 py-2 text-xs text-sam-ink-primary placeholder:text-sam-ink-muted focus:outline-none focus:border-sam-accent"
            />
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleCancel}
              className="px-3 py-1.5 rounded-sam-md bg-sam-surface border border-sam-border hover:bg-sam-subtle text-sam-ink-secondary font-medium transition-colors"
            >
              {active.options.cancelLabel ?? "Cancelar"}
            </button>
            <button
              ref={confirmBtnRef}
              type="submit"
              className={cn(
                "px-3.5 py-1.5 rounded-sam-md font-medium transition-colors",
                isDanger
                  ? "bg-sam-danger text-white hover:opacity-90"
                  : "bg-sam-accent text-sam-accent-fg hover:bg-sam-accent-hover"
              )}
            >
              {active.options.confirmLabel ?? (isConfirm ? "Confirmar" : "Salvar")}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
