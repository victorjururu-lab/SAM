"use client";

import React, { useRef } from "react";
import {
  Download,
  FileCode,
  FileSpreadsheet,
  FileText,
  History,
  Image as ImageIcon,
  LayoutTemplate,
  Link2,
  Lock,
  Maximize2,
  MessageSquare,
  Network,
  Printer,
  Type,
  Upload,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import type { PageFontFamily, SamPage } from "@/types/workspace";
import {
  exportDatabaseToCsv,
  exportPageToHtml,
  exportPageToMarkdown,
  parseMarkdownToBlocks,
} from "@/lib/import-export/converters";
import { parseCsvForDatabase } from "@/lib/import-export/csv-importer";
import { cn } from "@/lib/utils/cn";
import { samFetch } from "@/lib/firebase/client";
import { isGuestModeActive } from "@/lib/storage/guest-storage";

const PRESET_GRADIENTS = [
  "linear-gradient(135deg, #1e1b4b 0%, #312e81 48%, #0f766e 100%)",
  "linear-gradient(135deg, #042f2e 0%, #0d9488 55%, #1e293b 100%)",
  "linear-gradient(135deg, #3b0764 0%, #6d28d9 50%, #1d4ed8 100%)",
  "linear-gradient(135deg, #451a03 0%, #b45309 55%, #7c2d12 100%)",
  "linear-gradient(135deg, #0f172a 0%, #334155 100%)",
];

const PRESET_COLORS = ["#1e293b", "#312e81", "#134e4a", "#7f1d1d", "#365314"];

interface Props {
  page: SamPage;
  onClose: () => void;
}

export function PageSettingsPopover({ page, onClose }: Props) {
  const {
    blocks,
    databases,
    pages,
    properties,
    cellValues,
    currentUserId,
    updatePage,
    createPageVersion,
    importBlocksIntoNewPage,
    importCsvAsDatabase,
    openConnectionsPanel,
    setCommentsOpen,
    setVersionHistoryOpen,
    showToast,
  } = useWorkspaceStore();
  const topbarPosition = useAppearanceStore((s) => s.config.layout.topbarPosition);

  const importInputRef = useRef<HTMLInputElement>(null);
  const coverUploadRef = useRef<HTMLInputElement>(null);

  const hostedDb = databases.find((d) => d.hostPageId === page.id);

  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const safeSlug = (page.title || "sam-pagina")
    .toLowerCase()
    .replace(/[^a-z0-9À-ÿ]+/gi, "-")
    .replace(/^-|-$/g, "");

  const handleExportMarkdown = () => {
    const md = exportPageToMarkdown(page, blocks);
    triggerDownload(md, `${safeSlug}.md`, "text/markdown");
    onClose();
  };

  const handleExportHtml = () => {
    const html = exportPageToHtml(page, blocks);
    triggerDownload(html, `${safeSlug}.html`, "text/html");
    onClose();
  };

  const handleExportCsv = () => {
    const targetDb =
      hostedDb ??
      (page.parentDatabaseId
        ? databases.find((d) => d.id === page.parentDatabaseId)
        : databases[0]);
    if (!targetDb) return;
    const dbItems = pages.filter(
      (p) => p.parentDatabaseId === targetDb.id && !p.isInTrash
    );
    const dbProps = properties.filter((p) => p.databaseId === targetDb.id);
    const csv = exportDatabaseToCsv(targetDb, dbItems, dbProps, cellValues);
    triggerDownload(csv, `${safeSlug}.csv`, "text/csv");
    onClose();
  };

  const handleExportPdf = () => {
    onClose();
    setTimeout(() => {
      window.print();
    }, 120);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (fileList.length === 0) return;

    let importedNotes = 0;
    let importedDbs = 0;

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      const text = await file.text();
      const lower = file.name.toLowerCase();
      const baseTitle = file.name.replace(/\.[^.]+$/, "");

      if (lower.endsWith(".csv")) {
        const parsedCsv = parseCsvForDatabase(text);
        if (parsedCsv.columns.length > 0) {
          importCsvAsDatabase({
            title: baseTitle,
            parentPageId: page.id,
            columns: parsedCsv.columns,
            rows: parsedCsv.rows,
          });
          importedDbs++;
        }
        continue;
      }

      const { title, blocks: parsedBlocks } = parseMarkdownToBlocks(
        text,
        "temp",
        currentUserId
      );
      importBlocksIntoNewPage(
        lower.endsWith(".md") || lower.endsWith(".markdown") ? title : baseTitle,
        parsedBlocks,
        page.id,
        { navigate: i === fileList.length - 1 }
      );
      importedNotes++;
    }

    if (importedDbs > 0 && importedNotes > 0) {
      showToast(
        `${importedNotes} nota(s) e ${importedDbs} planilha(s) importada(s)!`
      );
    } else if (importedDbs > 0) {
      showToast(`${importedDbs} planilha(s) .csv importada(s) como Coleção!`);
    } else if (importedNotes > 0) {
      showToast(
        importedNotes > 1
          ? `${importedNotes} notas Markdown importadas!`
          : "Nota importada com sucesso!"
      );
    }
    onClose();
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (isGuestModeActive()) {
      const allowedImage = /^image\/(png|jpe?g|gif|webp)$/i.test(file.type);
      if (!allowedImage || file.size > 450 * 1024) {
        showToast("No modo convidado, envie imagens (PNG/JPG/WebP/GIF) de até 450 KB.");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          updatePage(page.id, { coverType: "IMAGE", coverValue: reader.result });
        }
      };
      reader.readAsDataURL(file);
      return;
    }

    const form = new FormData();
    form.append("file", file);
    try {
      const res = await samFetch("/api/import-export", {
        method: "POST",
        body: form,
      });
      if (res.ok) {
        const data = (await res.json()) as { url: string };
        updatePage(page.id, { coverType: "IMAGE", coverValue: data.url });
      } else {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(errBody.error || "Não foi possível enviar a imagem de capa.");
      }
    } catch {
      showToast("Falha de conexão ao enviar a capa.");
    }
  };

  const fontChoices: Array<{ id: PageFontFamily; label: string; sampleClass: string }> = [
    { id: "SANS", label: "Sans", sampleClass: "font-sans" },
    { id: "SERIF", label: "Serif", sampleClass: "font-serif" },
    { id: "MONO", label: "Mono", sampleClass: "font-mono" },
  ];

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div
        className={cn(
          "absolute right-0 z-50 w-80 max-w-[calc(100vw-24px)] max-h-[82vh] overflow-y-auto rounded-sam-lg bg-sam-elevated border border-sam-border shadow-sam-float p-3 space-y-3 animate-sam-spring-in text-xs",
          topbarPosition === "bottom" ? "bottom-10 top-auto" : "top-10"
        )}
      >
        {/* Atalhos da Nota: Conexões, Grafo Local, Comentários e Versões */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              openConnectionsPanel("CONNECTIONS");
            }}
            className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sam-sm border border-sam-border bg-sam-surface hover:bg-sam-subtle text-sam-ink-primary font-medium transition-colors"
          >
            <Link2 className="w-3.5 h-3.5 text-sam-accent" />
            <span>Conexões</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              openConnectionsPanel("LOCAL_GRAPH");
            }}
            className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sam-sm border border-sam-border bg-sam-surface hover:bg-sam-subtle text-sam-ink-primary font-medium transition-colors"
          >
            <Network className="w-3.5 h-3.5 text-sam-accent" />
            <span>Grafo Local</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              setCommentsOpen(true);
            }}
            className="sm:hidden flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sam-sm border border-sam-border bg-sam-surface hover:bg-sam-subtle text-sam-ink-primary font-medium transition-colors"
          >
            <MessageSquare className="w-3.5 h-3.5 text-sam-accent" />
            <span>Comentários</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              setVersionHistoryOpen(true);
            }}
            className="sm:hidden flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sam-sm border border-sam-border bg-sam-surface hover:bg-sam-subtle text-sam-ink-primary font-medium transition-colors"
          >
            <History className="w-3.5 h-3.5 text-sam-accent" />
            <span>Versões</span>
          </button>
        </div>

        {/* 1. Escolha de Fonte (Sans, Serif, Mono) */}
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted mb-1.5">
            Tipografia da Página
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {fontChoices.map((fc) => (
              <button
                key={fc.id}
                type="button"
                onClick={() => updatePage(page.id, { fontFamily: fc.id })}
                className={cn(
                  "py-2 px-2 rounded-sam-sm border text-center transition-all",
                  page.fontFamily === fc.id
                    ? "border-sam-accent bg-sam-accent-soft text-sam-accent font-semibold"
                    : "border-sam-border hover:bg-sam-subtle text-sam-ink-secondary"
                )}
              >
                <div className={cn("text-base leading-tight", fc.sampleClass)}>
                  Ag
                </div>
                <div className="text-[10px] mt-0.5">{fc.label}</div>
              </button>
            ))}
          </div>
        </div>

        {/* 2. Opções de Layout e Bloqueio */}
        <div className="space-y-1 pt-2 border-t border-sam-border">
          <SwitchRow
            icon={<Type className="w-3.5 h-3.5" />}
            label="Texto pequeno"
            checked={page.smallText}
            onChange={(v) => updatePage(page.id, { smallText: v })}
          />
          <SwitchRow
            icon={<Maximize2 className="w-3.5 h-3.5" />}
            label="Largura total (Full Width)"
            checked={page.fullWidth}
            onChange={(v) => updatePage(page.id, { fullWidth: v })}
          />
          <SwitchRow
            icon={<Lock className="w-3.5 h-3.5" />}
            label="Bloquear página (Page Lock)"
            checked={page.isLocked}
            onChange={(v) => updatePage(page.id, { isLocked: v })}
          />
          <SwitchRow
            icon={<LayoutTemplate className="w-3.5 h-3.5" />}
            label="Exibir painel de Backlinks"
            checked={page.showBacklinks}
            onChange={(v) => updatePage(page.id, { showBacklinks: v })}
          />
          <SwitchRow
            icon={<FileText className="w-3.5 h-3.5" />}
            label="Sumário automático no topo"
            checked={page.showTableOfContents}
            onChange={(v) => updatePage(page.id, { showTableOfContents: v })}
          />
          <SwitchRow
            icon={<LayoutTemplate className="w-3.5 h-3.5" />}
            label="Disponibilizar como Modelo"
            checked={page.isTemplate}
            onChange={(v) => updatePage(page.id, { isTemplate: v })}
          />
        </div>

        {/* 3. Personalização de Capa (Gradiente, Cor Sólida, Upload no Disco X) */}
        <div className="pt-2 border-t border-sam-border space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted">
              Capa da Página
            </span>
            {page.coverType !== "NONE" && (
              <button
                type="button"
                onClick={() =>
                  updatePage(page.id, { coverType: "NONE", coverValue: null })
                }
                className="text-[10px] text-sam-danger hover:underline"
              >
                Remover capa
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {PRESET_GRADIENTS.map((grad, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() =>
                  updatePage(page.id, { coverType: "GRADIENT", coverValue: grad })
                }
                style={{ background: grad }}
                className="w-7 h-5 rounded border border-white/20 hover:scale-105 transition-transform"
                title="Aplicar gradiente"
              />
            ))}
            {PRESET_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() =>
                  updatePage(page.id, { coverType: "COLOR", coverValue: hex })
                }
                style={{ backgroundColor: hex }}
                className="w-5 h-5 rounded-full border border-white/20 hover:scale-105 transition-transform"
                title="Aplicar cor sólida"
              />
            ))}
            <button
              type="button"
              onClick={() => coverUploadRef.current?.click()}
              className="px-2 py-1 rounded bg-sam-subtle hover:bg-sam-border text-[11px] flex items-center gap-1 text-sam-ink-primary"
            >
              <ImageIcon className="w-3 h-3" />
              Upload
            </button>
            <input
              ref={coverUploadRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleCoverUpload}
            />
          </div>
        </div>

        {/* 4. Checkpoint & Importação / Exportação (MD, HTML, CSV, PDF) */}
        <div className="pt-2 border-t border-sam-border space-y-1.5">
          <button
            type="button"
            onClick={() => {
              createPageVersion(page.id, "MANUAL_CHECKPOINT");
              onClose();
            }}
            className="w-full py-1.5 px-2.5 rounded-sam-sm bg-sam-subtle hover:bg-sam-border text-sam-ink-primary font-medium text-left flex items-center justify-between"
          >
            <span>Salvar Checkpoint de Versão</span>
            <span className="text-[10px] text-sam-ink-muted">Snapshot</span>
          </button>

          <div className="text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted pt-1">
            Exportar & Importar
          </div>
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="flex items-center gap-1.5 px-2 py-1.5 rounded bg-sam-surface hover:bg-sam-subtle text-sam-ink-secondary"
            >
              <Download className="w-3.5 h-3.5 text-sam-accent" />
              Markdown (.md)
            </button>
            <button
              type="button"
              onClick={handleExportHtml}
              className="flex items-center gap-1.5 px-2 py-1.5 rounded bg-sam-surface hover:bg-sam-subtle text-sam-ink-secondary"
            >
              <FileCode className="w-3.5 h-3.5 text-sam-accent" />
              HTML (.html)
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-2 py-1.5 rounded bg-sam-surface hover:bg-sam-subtle text-sam-ink-secondary"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-sam-ai" />
              Dados (.csv)
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className="flex items-center gap-1.5 px-2 py-1.5 rounded bg-sam-surface hover:bg-sam-subtle text-sam-ink-secondary"
            >
              <Printer className="w-3.5 h-3.5 text-sam-ink-primary" />
              PDF / Imprimir
            </button>
          </div>

          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 rounded border border-dashed border-sam-borderStrong hover:border-sam-accent text-sam-ink-secondary hover:text-sam-accent transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            Importar .md (lote) ou Planilha .csv
          </button>
          <input
            ref={importInputRef}
            type="file"
            multiple
            accept=".md,.markdown,.txt,.csv"
            className="hidden"
            onChange={handleImportFile}
          />
        </div>
      </div>
    </>
  );
}

function SwitchRow({
  icon,
  label,
  checked,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="w-full flex items-center justify-between px-2 py-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-secondary"
    >
      <span className="flex items-center gap-2">
        <span className="text-sam-ink-muted">{icon}</span>
        <span>{label}</span>
      </span>
      <span
        className={cn(
          "w-7 h-4 rounded-full transition-colors flex items-center px-0.5",
          checked ? "bg-sam-accent justify-end" : "bg-sam-borderStrong justify-start"
        )}
      >
        <span className="w-3 h-3 rounded-full bg-white shadow-sm" />
      </span>
    </button>
  );
}
