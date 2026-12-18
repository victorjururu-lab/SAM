"use client";

import { create } from "zustand";

export interface SamConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export interface SamPromptOptions {
  title: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  inputType?: "text" | "url";
}

type ActiveDialog =
  | {
      kind: "CONFIRM";
      options: SamConfirmOptions;
      resolve: (val: boolean) => void;
    }
  | {
      kind: "PROMPT";
      options: SamPromptOptions;
      resolve: (val: string | null) => void;
    };

interface DialogStoreState {
  active: ActiveDialog | null;
  openConfirm: (options: SamConfirmOptions) => Promise<boolean>;
  openPrompt: (options: SamPromptOptions) => Promise<string | null>;
  closeConfirm: (accepted: boolean) => void;
  closePrompt: (value: string | null) => void;
}

export const useDialogStore = create<DialogStoreState>((set, get) => ({
  active: null,

  openConfirm: (options) =>
    new Promise<boolean>((resolve) => {
      const prev = get().active;
      if (prev) {
        if (prev.kind === "CONFIRM") prev.resolve(false);
        else prev.resolve(null);
      }
      set({ active: { kind: "CONFIRM", options, resolve } });
    }),

  openPrompt: (options) =>
    new Promise<string | null>((resolve) => {
      const prev = get().active;
      if (prev) {
        if (prev.kind === "CONFIRM") prev.resolve(false);
        else prev.resolve(null);
      }
      set({ active: { kind: "PROMPT", options, resolve } });
    }),

  closeConfirm: (accepted) => {
    const cur = get().active;
    set({ active: null });
    if (cur && cur.kind === "CONFIRM") {
      cur.resolve(accepted);
    }
  },

  closePrompt: (value) => {
    const cur = get().active;
    set({ active: null });
    if (cur && cur.kind === "PROMPT") {
      cur.resolve(value);
    }
  },
}));

export function samConfirm(
  titleOrOpts: string | SamConfirmOptions
): Promise<boolean> {
  const opts: SamConfirmOptions =
    typeof titleOrOpts === "string" ? { title: titleOrOpts } : titleOrOpts;
  return useDialogStore.getState().openConfirm(opts);
}

export function samPrompt(
  titleOrOpts: string | SamPromptOptions,
  defaultValue?: string
): Promise<string | null> {
  const opts: SamPromptOptions =
    typeof titleOrOpts === "string"
      ? { title: titleOrOpts, defaultValue }
      : titleOrOpts;
  return useDialogStore.getState().openPrompt(opts);
}
