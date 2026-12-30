"use client";

import React, { useMemo, useState } from "react";
import {
  BookA,
  Download,
  FileText,
  Palette,
  Pencil,
  Plus,
  Printer,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import {
  findPagesUsingGlossaryEntry,
  GLOSSARY_COLOR_STYLES,
  parseGlossaryBulkText,
} from "@/lib/glossary/glossary-matcher";
import { SamShareModal } from "@/components/share/sam-share-modal";
import type {
  CanvasColorKey,
  SamGlossaryEntry,
  SamPage,
} from "@/types/workspace";
import { cn } from "@/lib/utils/cn";

const ALL_COLORS: CanvasColorKey[] = [
  "violet",
  "cobalt",
  "teal",
  "emerald",
  "amber",
  "rose",
  "default",
];

type SortMode = "ALPHA" | "RECENT" | "CATEGORY";

export function SamGlossaryView({ page }: { page: SamPage }) {
  const glossary = useWorkspaceStore((s) => s.glossaries?.[page.id]);
  const pages = useWorkspaceStore((s) => s.pages);
  const blocks = useWorkspaceStore((s) => s.blocks);
  const canvases = useWorkspaceStore((s) => s.canvases);
  const updatePage = useWorkspaceStore((s) => s.updatePage);
  const updateGlossaryMeta = useWorkspaceStore((s) => s.updateGlossaryMeta);
  const addGlossaryEntry = useWorkspaceStore((s) => s.addGlossaryEntry);
  const updateGlossaryEntry = useWorkspaceStore((s) => s.updateGlossaryEntry);
  const deleteGlossaryEntry = useWorkspaceStore((s) => s.deleteGlossaryEntry);
  const importGlossaryEntries = useWorkspaceStore(
    (s) => s.importGlossaryEntries
  );
  const openPageInTab = useWorkspaceStore((s) => s.openPageInTab);
  const setAiPanelOpen = useWorkspaceStore((s) => s.setAiPanelOpen);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const entries = glossary?.entries ?? [];
  const accentColor: CanvasColorKey = glossary?.accentColor ?? "violet";

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("__ALL__");
  const [sortMode, setSortMode] = useState<SortMode>("ALPHA");

  // Formulário de nova palavra
  const [newTerm, setNewTerm] = useState("");
  const [newDef, setNewDef] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [newAliases, setNewAliases] = useState("");
  const [newColor, setNewColor] = useState<CanvasColorKey | "">("");
  const [newCaseSensitive, setNewCaseSensitive] = useState(false);

  // Edição inline
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    term: string;
    definition: string;
    category: string;
    aliases: string;
    color: CanvasColorKey | "";
    caseSensitive: boolean;
  }>({
    term: "",
    definition: "",
    category: "",
    aliases: "",
    color: "",
    caseSensitive: false,
  });

  // Importação em lote
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [expandedOccurrencesId, setExpandedOccurrencesId] = useState<
    string | null
  >(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      if (e.category?.trim()) set.add(e.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = entries.filter((e) => {
      if (
        selectedCategory !== "__ALL__" &&
        (e.category?.trim() || "") !== selectedCategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        e.term.toLowerCase().includes(q) ||
        e.definition.toLowerCase().includes(q) ||
        (e.category ?? "").toLowerCase().includes(q) ||
        (e.aliases ?? []).some((a) => a.toLowerCase().includes(q))
      );
    });

    if (sortMode === "RECENT") {
      return [...list].sort((a, b) =>
        (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")
      );
    }
    if (sortMode === "CATEGORY") {
      return [...list].sort((a, b) => {
        const ca = a.category || "zzz";
        const cb = b.category || "zzz";
        const byCat = ca.localeCompare(cb, "pt-BR");
        return byCat !== 0 ? byCat : a.term.localeCompare(b.term, "pt-BR");
      });
    }
    return [...list].sort((a, b) => a.term.localeCompare(b.term, "pt-BR"));
  }, [entries, search, selectedCategory, sortMode]);

  const occurrencesByEntryId = useMemo(() => {
    const map = new Map<
      string,
      Array<{ pageId: string; title: string; kind: SamPage["kind"] }>
    >();
    for (const e of filteredEntries) {
      map.set(e.id, findPagesUsingGlossaryEntry(e, pages, blocks, canvases));
    }
    return map;
  }, [blocks, canvases, filteredEntries, pages]);

  const handleAdd = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!newTerm.trim() || !newDef.trim()) {
      showToast("Preencha a palavra e o significado.");
      return;
    }
    const created = addGlossaryEntry(page.id, {
      term: newTerm,
      definition: newDef,
      category: newCategory || undefined,
      aliases: newAliases
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean),
      color: newColor || undefined,
      caseSensitive: newCaseSensitive,
    });
    if (created) {
      setNewTerm("");
      setNewDef("");
      setNewAliases("");
      setNewColor("");
      setNewCaseSensitive(false);
      showToast(`"${created.term}" adicionado ao glossário!`);
    }
  };

  const startEdit = (e: SamGlossaryEntry) => {
    setEditingId(e.id);
    setEditDraft({
      term: e.term,
      definition: e.definition,
      category: e.category ?? "",
      aliases: (e.aliases ?? []).join(", "),
      color: e.color ?? "",
      caseSensitive: Boolean(e.caseSensitive),
    });
  };

  const commitEdit = (entryId: string) => {
    if (!editDraft.term.trim() || !editDraft.definition.trim()) {
      showToast("A palavra e o significado não podem ficar vazios.");
      return;
    }
    updateGlossaryEntry(page.id, entryId, {
      term: editDraft.term,
      definition: editDraft.definition,
      category: editDraft.category,
      aliases: editDraft.aliases
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean),
      color: editDraft.color || undefined,
      caseSensitive: editDraft.caseSensitive,
    });
    setEditingId(null);
    showToast("Termo atualizado!");
  };

  const handleBulkImport = () => {
    const parsed = parseGlossaryBulkText(bulkText);
    if (parsed.length === 0) {
      showToast(
        "Use o formato 'Palavra: Significado' (uma por linha) para importar."
      );
      return;
    }
    const count = importGlossaryEntries(page.id, parsed);
    setBulkText("");
    setBulkOpen(false);
    showToast(
      count > 0
        ? `${count} termo(s) importado(s) para o glossário!`
        : "Todos esses termos já existiam no glossário."
    );
  };

  const handleExportText = () => {
    const lines = entries.map((e) => {
      const cat = e.category ? ` [${e.category}]` : "";
      return `${e.term}${cat}: ${e.definition}`;
    });
    const blob = new Blob([lines.join("\n")], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(page.title || "glossario").replace(/[^\wÀ-ÿ-]+/g, "_")}.txt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Glossário exportado em .txt!");
  };

  return (
    <div className="h-full overflow-y-auto px-4 md:px-10 py-6 md:py-10">
      <div className="max-w-4xl mx-auto space-y-6 pb-20">
        {/* Cabeçalho do Glossário */}
        <header className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border bg-sam-surface border-sam-border text-sam-ink-secondary">
              <BookA
                className="w-3.5 h-3.5"
                style={{ color: GLOSSARY_COLOR_STYLES[accentColor].dot }}
              />
              <span>Glossário</span>
              <span className="text-sam-ink-muted">·</span>
              <span className="text-sam-ink-muted">
                {entries.length} {entries.length === 1 ? "termo" : "termos"}
              </span>
            </div>

            <div className="sam-no-print flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sam-sm bg-sam-surface hover:bg-sam-subtle border border-sam-border text-xs text-sam-ink-secondary"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Compartilhar</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sam-sm bg-sam-surface hover:bg-sam-subtle border border-sam-border text-xs text-sam-ink-secondary"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setBulkOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sam-sm bg-sam-surface hover:bg-sam-subtle border border-sam-border text-xs text-sam-ink-secondary"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Importar lista</span>
              </button>
              {entries.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportText}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sam-sm bg-sam-surface hover:bg-sam-subtle border border-sam-border text-xs text-sam-ink-secondary"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setAiPanelOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sam-sm bg-sam-ai-soft border border-sam-ai/30 text-xs font-medium text-sam-ai hover:opacity-90"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Usar com IA</span>
              </button>
            </div>
          </div>

          <input
            type="text"
            value={page.title}
            onChange={(e) => updatePage(page.id, { title: e.target.value })}
            placeholder="Nome do Glossário (ex.: Estudos, Trabalho, Finanças, Idiomas...)"
            className="w-full bg-transparent font-serif text-3xl md:text-4xl font-bold text-sam-ink-primary placeholder:text-sam-ink-faint focus:outline-none"
          />

          <input
            type="text"
            value={glossary?.description ?? ""}
            onChange={(e) =>
              updateGlossaryMeta(page.id, { description: e.target.value })
            }
            placeholder="Descrição ou gênero deste glossário (opcional)..."
            className="w-full bg-transparent text-sm text-sam-ink-secondary placeholder:text-sam-ink-faint focus:outline-none"
          />

          <div className="flex items-center gap-2 flex-wrap pt-1">
            <span className="inline-flex items-center gap-1 text-[11px] text-sam-ink-muted">
              <Palette className="w-3.5 h-3.5" />
              Cor de destaque nas notas e Canvas:
            </span>
            <div className="flex items-center gap-1.5">
              {ALL_COLORS.map((ck) => (
                <button
                  key={ck}
                  type="button"
                  onClick={() =>
                    updateGlossaryMeta(page.id, { accentColor: ck })
                  }
                  style={{ backgroundColor: GLOSSARY_COLOR_STYLES[ck].dot }}
                  className={cn(
                    "w-5 h-5 rounded-full border-2 transition-transform",
                    accentColor === ck
                      ? "border-sam-ink-primary scale-110"
                      : "border-transparent opacity-75 hover:opacity-100"
                  )}
                  title={GLOSSARY_COLOR_STYLES[ck].label}
                  aria-label={`Cor ${GLOSSARY_COLOR_STYLES[ck].label}`}
                />
              ))}
            </div>
          </div>
        </header>

        {/* Painel de importação em lote */}
        {bulkOpen && (
          <div className="rounded-sam-lg bg-sam-surface border border-sam-border p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-sam-ink-primary">
                Importar vários termos de uma vez
              </div>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[11px] text-sam-ink-muted leading-relaxed">
              Cole uma palavra por linha no formato{" "}
              <code className="px-1 py-0.5 rounded bg-sam-canvas border border-sam-border">
                Palavra: Significado
              </code>{" "}
              ou com categoria opcional:{" "}
              <code className="px-1 py-0.5 rounded bg-sam-canvas border border-sam-border">
                ROI [Finanças]: Retorno sobre o investimento
              </code>
              .
            </p>
            <textarea
              rows={5}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={
                "ROI [Finanças]: Retorno sobre o investimento\nPrazo: Data limite de entrega do projeto\nHome office: Trabalho realizado de casa"
              }
              className="w-full rounded-sam-md bg-sam-canvas border border-sam-border px-3 py-2 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent resize-y"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="px-3 py-1.5 rounded-sam-sm text-xs text-sam-ink-secondary hover:bg-sam-subtle"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleBulkImport}
                className="px-3.5 py-1.5 rounded-sam-sm bg-sam-accent text-sam-accent-fg text-xs font-semibold hover:bg-sam-accent-hover"
              >
                Importar termos
              </button>
            </div>
          </div>
        )}

        {/* Formulário de adicionar nova palavra */}
        <form
          onSubmit={handleAdd}
          className="sam-no-print rounded-sam-xl bg-sam-elevated border border-sam-border shadow-xs p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-sam-ink-primary flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-sam-accent" />
            Adicionar nova palavra ao glossário
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
              placeholder="Palavra ou expressão (ex.: Sigla, termo ou conceito)"
              className="md:col-span-2 rounded-sam-md bg-sam-canvas border border-sam-border px-3 py-2 text-sm text-sam-ink-primary focus:outline-none focus:border-sam-accent"
            />
            <input
              type="text"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="Categoria (ex.: Conceito, Sigla, Projeto...)"
              className="rounded-sam-md bg-sam-canvas border border-sam-border px-3 py-2 text-sm text-sam-ink-primary focus:outline-none focus:border-sam-accent"
            />
          </div>

          <textarea
            rows={2}
            value={newDef}
            onChange={(e) => setNewDef(e.target.value)}
            placeholder="Significado ou explicação que aparecerá ao passar o mouse / tocar nesta palavra..."
            className="w-full rounded-sam-md bg-sam-canvas border border-sam-border px-3 py-2 text-sm text-sam-ink-primary focus:outline-none focus:border-sam-accent resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
              <input
                type="text"
                value={newAliases}
                onChange={(e) => setNewAliases(e.target.value)}
                placeholder="Variações/plurais (opcional, separadas por vírgula)"
                className="flex-1 min-w-[180px] rounded-sam-sm bg-sam-canvas border border-sam-border px-2.5 py-1.5 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
              />
              <label className="inline-flex items-center gap-1.5 text-[11px] text-sam-ink-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={newCaseSensitive}
                  onChange={(e) => setNewCaseSensitive(e.target.checked)}
                  className="accent-[hsl(var(--sam-accent))]"
                />
                <span>Diferenciar Aa</span>
              </label>
              <div className="flex items-center gap-1">
                {ALL_COLORS.map((ck) => (
                  <button
                    key={ck}
                    type="button"
                    onClick={() => setNewColor(newColor === ck ? "" : ck)}
                    style={{ backgroundColor: GLOSSARY_COLOR_STYLES[ck].dot }}
                    className={cn(
                      "w-4 h-4 rounded-full border",
                      newColor === ck
                        ? "border-sam-ink-primary scale-115"
                        : "border-transparent opacity-60 hover:opacity-100"
                    )}
                    title={`Cor opcional: ${GLOSSARY_COLOR_STYLES[ck].label}`}
                  />
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sam-md bg-sam-accent text-sam-accent-fg text-xs font-semibold hover:bg-sam-accent-hover shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Adicionar palavra
            </button>
          </div>
        </form>

        {/* Barra de busca, filtros e ordenação */}
        {entries.length > 0 && (
          <div className="sam-no-print flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-sam-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar palavra, significado ou variação..."
                className="w-full pl-8 pr-3 py-1.5 rounded-sam-md bg-sam-surface border border-sam-border text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
              />
            </div>

            {categories.length > 0 && (
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="px-2.5 py-1.5 rounded-sam-md bg-sam-surface border border-sam-border text-xs text-sam-ink-primary focus:outline-none"
              >
                <option value="__ALL__">Todas as categorias</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            )}

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="px-2.5 py-1.5 rounded-sam-md bg-sam-surface border border-sam-border text-xs text-sam-ink-primary focus:outline-none"
            >
              <option value="ALPHA">Ordem A–Z</option>
              <option value="RECENT">Mais recentes</option>
              <option value="CATEGORY">Por categoria</option>
            </select>
          </div>
        )}

        {/* Lista de termos */}
        {filteredEntries.length === 0 ? (
          <div className="rounded-sam-xl border border-dashed border-sam-border bg-sam-surface/40 p-8 text-center space-y-2">
            <BookA className="w-8 h-8 mx-auto text-sam-ink-faint" />
            <div className="text-sm font-medium text-sam-ink-secondary">
              {entries.length === 0
                ? "Este glossário ainda está vazio"
                : "Nenhum termo encontrado para esta busca"}
            </div>
            <p className="text-xs text-sam-ink-muted max-w-md mx-auto">
              {entries.length === 0
                ? "Adicione palavras acima. Sempre que elas aparecerem em qualquer nota ou quadro Canvas deste cofre, você poderá passar o mouse (PC) ou tocar (celular) para ver o significado na hora!"
                : "Tente limpar o filtro de busca ou escolher outra categoria."}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredEntries.map((entry) => {
              const effColor: CanvasColorKey = entry.color ?? accentColor;
              const style =
                GLOSSARY_COLOR_STYLES[effColor] ?? GLOSSARY_COLOR_STYLES.violet;
              const hits = occurrencesByEntryId.get(entry.id) ?? [];
              const isEditing = editingId === entry.id;
              const showHits = expandedOccurrencesId === entry.id;

              return (
                <div
                  key={entry.id}
                  className="rounded-sam-lg bg-sam-elevated border border-sam-border p-4 space-y-2 transition-colors hover:border-sam-borderStrong"
                >
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={editDraft.term}
                          onChange={(e) =>
                            setEditDraft((d) => ({ ...d, term: e.target.value }))
                          }
                          className="md:col-span-2 rounded-sam-sm bg-sam-canvas border border-sam-border px-2.5 py-1.5 text-sm font-semibold text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                        />
                        <input
                          type="text"
                          value={editDraft.category}
                          onChange={(e) =>
                            setEditDraft((d) => ({
                              ...d,
                              category: e.target.value,
                            }))
                          }
                          placeholder="Categoria"
                          className="rounded-sam-sm bg-sam-canvas border border-sam-border px-2.5 py-1.5 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                        />
                      </div>
                      <textarea
                        rows={3}
                        value={editDraft.definition}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            definition: e.target.value,
                          }))
                        }
                        className="w-full rounded-sam-sm bg-sam-canvas border border-sam-border px-2.5 py-1.5 text-sm text-sam-ink-primary focus:outline-none focus:border-sam-accent resize-y"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[180px]">
                          <input
                            type="text"
                            value={editDraft.aliases}
                            onChange={(e) =>
                              setEditDraft((d) => ({
                                ...d,
                                aliases: e.target.value,
                              }))
                            }
                            placeholder="Variações (vírgula)"
                            className="flex-1 min-w-[140px] rounded-sam-sm bg-sam-canvas border border-sam-border px-2 py-1 text-xs text-sam-ink-primary"
                          />
                          <label className="inline-flex items-center gap-1 text-[11px] text-sam-ink-secondary">
                            <input
                              type="checkbox"
                              checked={editDraft.caseSensitive}
                              onChange={(e) =>
                                setEditDraft((d) => ({
                                  ...d,
                                  caseSensitive: e.target.checked,
                                }))
                              }
                            />
                            Aa
                          </label>
                          <div className="flex items-center gap-1">
                            {ALL_COLORS.map((ck) => (
                              <button
                                key={ck}
                                type="button"
                                onClick={() =>
                                  setEditDraft((d) => ({
                                    ...d,
                                    color: d.color === ck ? "" : ck,
                                  }))
                                }
                                style={{
                                  backgroundColor:
                                    GLOSSARY_COLOR_STYLES[ck].dot,
                                }}
                                className={cn(
                                  "w-4 h-4 rounded-full border",
                                  editDraft.color === ck
                                    ? "border-sam-ink-primary scale-115"
                                    : "border-transparent opacity-60 hover:opacity-100"
                                )}
                              />
                            ))}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1 rounded-sam-sm text-xs text-sam-ink-secondary hover:bg-sam-subtle"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => commitEdit(entry.id)}
                            className="px-3 py-1 rounded-sam-sm bg-sam-accent text-sam-accent-fg text-xs font-semibold"
                          >
                            Salvar
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: style.dot }}
                          />
                          <h3 className="font-serif text-lg font-bold text-sam-ink-primary break-words">
                            {entry.term}
                          </h3>
                          {entry.category && (
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-full text-[10px] font-medium border",
                                style.badge
                              )}
                            >
                              {entry.category}
                            </span>
                          )}
                          {entry.caseSensitive && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-sam-subtle text-sam-ink-muted"
                              title="Diferencia maiúsculas de minúsculas"
                            >
                              Aa
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEdit(entry)}
                            className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
                            title="Editar termo"
                            aria-label="Editar termo"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              deleteGlossaryEntry(page.id, entry.id);
                              showToast(`"${entry.term}" removido.`);
                            }}
                            className="p-1.5 rounded-sam-sm hover:bg-sam-danger/15 text-sam-ink-muted hover:text-sam-danger"
                            title="Excluir termo"
                            aria-label="Excluir termo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="text-sm text-sam-ink-secondary leading-relaxed whitespace-pre-wrap break-words">
                        {entry.definition}
                      </p>

                      <div className="flex items-center justify-between gap-2 flex-wrap pt-1 text-[11px] text-sam-ink-muted">
                        <div className="flex items-center gap-2 flex-wrap">
                          {entry.aliases && entry.aliases.length > 0 && (
                            <span>
                              Variações:{" "}
                              <span className="text-sam-ink-secondary">
                                {entry.aliases.join(", ")}
                              </span>
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedOccurrencesId(showHits ? null : entry.id)
                          }
                          className={cn(
                            "inline-flex items-center gap-1 px-2 py-0.5 rounded-full border transition-colors",
                            hits.length > 0
                              ? "border-sam-border bg-sam-surface text-sam-ink-secondary hover:border-sam-accent/50"
                              : "border-transparent text-sam-ink-faint"
                          )}
                        >
                          <FileText className="w-3 h-3" />
                          <span>
                            {hits.length === 0
                              ? "Ainda não citado"
                              : `Aparece em ${hits.length} ${hits.length === 1 ? "local" : "locais"}`}
                          </span>
                        </button>
                      </div>

                      {showHits && hits.length > 0 && (
                        <div className="pt-2 mt-1 border-t border-sam-border/60 flex flex-wrap gap-1.5">
                          {hits.map((hit) => (
                            <button
                              key={hit.pageId}
                              type="button"
                              onClick={() =>
                                openPageInTab(hit.pageId, { inNewTab: true })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-sam-sm bg-sam-surface hover:bg-sam-accent-soft border border-sam-border text-[11px] text-sam-ink-primary hover:text-sam-accent transition-colors"
                            >
                              <span className="truncate max-w-[200px]">
                                {hit.title}
                              </span>
                              {hit.kind === "CANVAS" && (
                                <span className="text-[9px] text-sam-ai">
                                  canvas
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {shareOpen && (
        <SamShareModal page={page} onClose={() => setShareOpen(false)} />
      )}
    </div>
  );
}
