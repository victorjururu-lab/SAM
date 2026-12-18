"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Archive,
  CalendarDays,
  Check,
  CheckSquare,
  Download,
  FileUp,
  FolderOpen,
  FolderSync,
  HardDrive,
  LayoutGrid,
  LayoutTemplate,
  Moon,
  Network,
  Paintbrush,
  Palette,
  PanelLeft,
  Plus,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Vault,
  X,
} from "lucide-react";
import { SamLogo } from "@/components/brand/sam-logo";
import {
  SAM_VAULT_ICON_KEYS,
  SamVaultIcon,
} from "@/components/brand/sam-item-icon";
import {
  SamRibbonAccountButton,
  useSamAuth,
} from "@/components/auth/sam-auth-gate";
import { usePwaInstall } from "@/components/pwa/pwa-register";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { samConfirm } from "@/stores/dialog-store";
import {
  buildVaultBackupZip,
  parseVaultBackupFile,
} from "@/lib/import-export/zip-backup";
import { parseMarkdownToBlocks } from "@/lib/import-export/converters";
import { parseCsvForDatabase } from "@/lib/import-export/csv-importer";
import { SamStorageSettingsPanel } from "@/components/storage/sam-storage-settings-panel";
import { cn } from "@/lib/utils/cn";

const VAULT_ICONS = [...SAM_VAULT_ICON_KEYS];

export function WorkspaceIconRibbon({
  orientation = "vertical",
  side = "left",
  hideBar = false,
}: {
  orientation?: "vertical" | "horizontal";
  side?: "left" | "right";
  hideBar?: boolean;
} = {}) {
  const {
    isSidebarOpen,
    setSidebarOpen,
    setSearchOpen,
    openTodayDailyNote,
    openGlobalGraphInTab,
    openTasksInboxInTab,
    setTemplatesModalOpen,
    createCanvasPage,
    createDatabase,
    isAiPanelOpen,
    setAiPanelOpen,
    setRightPanelTab,
    isVaultSwitcherOpen,
    setVaultSwitcherOpen,
    activeVaultId,
    vaultsMeta,
    switchVault,
    createVault,
    deleteVault,
    openExternalDiskFolderAsVault,
    restoreVaultFromBackup,
    importBlocksIntoNewPage,
    importCsvAsDatabase,
    currentUserId,
    showToast,
  } = useWorkspaceStore();

  const backupRestoreInputRef = useRef<HTMLInputElement>(null);
  const batchImportInputRef = useRef<HTMLInputElement>(null);

  const {
    config: appearance,
    toggleDarkLightQuick,
    setCustomizerOpen,
  } = useAppearanceStore();
  const isDark = appearance.isDark;
  const isHoriz = orientation === "horizontal";

  const [tabMode, setTabMode] = useState<"LIST" | "NEW" | "OPEN_FOLDER" | "STORAGE">("LIST");
  const [newVaultName, setNewVaultName] = useState("");
  const [newVaultIcon, setNewVaultIcon] = useState("book");
  const [externalFolderPath, setExternalFolderPath] = useState("X:\\sam\\Cofres");
  const [externalName, setExternalName] = useState("");
  const [folderStatus, setFolderStatus] = useState<string | null>(null);
  const [loadingFolder, setLoadingFolder] = useState(false);

  const currentVault = vaultsMeta.find((v) => v.id === activeVaultId);
  const { canInstall, installApp } = usePwaInstall();
  const { cloudEnabled } = useSamAuth();

  useEffect(() => {
    if (!isVaultSwitcherOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setVaultSwitcherOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isVaultSwitcherOpen, setVaultSwitcherOpen]);

  return (
    <>
      {!hideBar && (
      <nav
        aria-label="Barra rápida de ícones"
        className={cn(
          "hidden md:flex shrink-0 bg-sam-surface items-center justify-between select-none z-30",
          isHoriz
            ? "w-full h-11 px-3 border-b border-sam-border flex-row"
            : cn(
                "w-12 h-full py-3 flex-col",
                side === "right"
                  ? "border-l border-sam-border"
                  : "border-r border-sam-border"
              )
        )}
      >
        {/* Topo / Esquerda: Emblema SAM + Atalhos Principais */}
        <div
          className={cn(
            "flex items-center gap-1.5",
            isHoriz ? "flex-row" : "flex-col"
          )}
        >
          <div className={isHoriz ? "mr-2" : "mb-2"} title="SAM — Seu Caderno Inteligente">
            <SamLogo size={28} showWordmark={isHoriz} />
          </div>

          <RibbonBtn
            active={isSidebarOpen}
            icon={<PanelLeft className="w-4 h-4" />}
            label="Explorador de Pastas e Notas"
            onClick={() => setSidebarOpen(!isSidebarOpen)}
          />

          <RibbonBtn
            icon={<Search className="w-4 h-4" />}
            label="Busca Rápida (Ctrl+K)"
            onClick={() => setSearchOpen(true)}
          />

          <RibbonBtn
            icon={<CalendarDays className="w-4 h-4" />}
            label="Abrir Nota Diária de Hoje"
            onClick={openTodayDailyNote}
          />

          <RibbonBtn
            icon={<CheckSquare className="w-4 h-4" />}
            label="Central de Tarefas & Lembretes"
            onClick={() => openTasksInboxInTab(true)}
          />

          <RibbonBtn
            icon={<LayoutTemplate className="w-4 h-4" />}
            label="Galeria de Modelos"
            onClick={() => setTemplatesModalOpen(true)}
          />

          <RibbonBtn
            icon={<Network className="w-4 h-4" />}
            label="Mapa de Conexões (Grafo Global)"
            onClick={() => openGlobalGraphInTab(true)}
          />

          <RibbonBtn
            icon={<Palette className="w-4 h-4" />}
            label="Novo Quadro Branco (.canvas)"
            onClick={() => createCanvasPage("Novo Quadro", null)}
          />

          <RibbonBtn
            icon={<LayoutGrid className="w-4 h-4" />}
            label="Nova Coleção (Tabela, Kanban, Gráficos...)"
            onClick={() =>
              createDatabase({
                displayMode: "FULL_PAGE",
                name: "Nova Coleção",
              })
            }
          />
        </div>

        {/* Base / Direita: Chatbot IA, Personalizar, Tema e Cofres */}
        <div
          className={cn(
            "flex items-center gap-1.5",
            isHoriz ? "flex-row" : "flex-col"
          )}
        >
          <RibbonBtn
            active={isAiPanelOpen}
            highlightAi
            icon={<Sparkles className="w-4 h-4" />}
            label="Assistente de IA (Ctrl+J)"
            onClick={() => {
              if (!isAiPanelOpen) {
                setRightPanelTab("AI");
              } else {
                setAiPanelOpen(false);
              }
            }}
          />

          <RibbonBtn
            icon={<Paintbrush className="w-4 h-4" />}
            label="Personalizar cores, balões, fundo e posição"
            onClick={() => setCustomizerOpen(true)}
          />

          {canInstall && (
            <RibbonBtn
              icon={<Download className="w-4 h-4" />}
              label="Instalar SAM como aplicativo"
              onClick={installApp}
            />
          )}

          <RibbonBtn
            icon={
              isDark ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )
            }
            label={isDark ? "Tema Claro" : "Tema Escuro"}
            onClick={toggleDarkLightQuick}
          />

          <button
            type="button"
            onClick={() => {
              setTabMode("LIST");
              setFolderStatus(null);
              setVaultSwitcherOpen(true);
            }}
            title={`Cofre Ativo: ${currentVault?.name ?? "Cofre"} (Trocar ou abrir pasta .md)`}
            className="w-8 h-8 rounded-sam-sm bg-sam-elevated border border-sam-border hover:border-sam-accent text-sam-ink-secondary hover:text-sam-accent flex items-center justify-center transition-colors"
          >
            <SamVaultIcon icon={currentVault?.icon} className="w-4 h-4" />
          </button>

          <SamRibbonAccountButton />
        </div>
      </nav>
      )}

      {/* Modal Minimalista de Gerenciamento de Cofres & Pastas .md no Disco X: */}
      {isVaultSwitcherOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setVaultSwitcherOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-sam-xl bg-sam-elevated border border-sam-border shadow-sam-float overflow-hidden text-xs animate-sam-spring-in"
          >
            <div className="px-4 py-3 border-b border-sam-border flex items-center justify-between bg-sam-surface">
              <div className="flex items-center gap-2 font-semibold text-sm text-sam-ink-primary">
                <Vault className="w-4 h-4 text-sam-accent" />
                <span>Seus Cofres de Anotações</span>
              </div>
              <button
                type="button"
                onClick={() => setVaultSwitcherOpen(false)}
                className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Abas do Gerenciador de Cofres */}
            <div className="px-4 pt-3 flex items-center gap-1 border-b border-sam-border">
              <button
                type="button"
                onClick={() => setTabMode("LIST")}
                className={cn(
                  "px-3 py-1.5 border-b-2 font-medium transition-colors",
                  tabMode === "LIST"
                    ? "border-sam-accent text-sam-accent"
                    : "border-transparent text-sam-ink-muted hover:text-sam-ink-primary"
                )}
              >
                Meus Cofres
              </button>
              {!cloudEnabled && (
                <button
                  type="button"
                  onClick={() => setTabMode("OPEN_FOLDER")}
                  className={cn(
                    "px-3 py-1.5 border-b-2 font-medium transition-colors flex items-center gap-1.5",
                    tabMode === "OPEN_FOLDER"
                      ? "border-sam-accent text-sam-accent"
                      : "border-transparent text-sam-ink-muted hover:text-sam-ink-primary"
                  )}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Abrir Pasta .md do Computador
                </button>
              )}
              <button
                type="button"
                onClick={() => setTabMode("STORAGE")}
                className={cn(
                  "px-3 py-1.5 border-b-2 font-medium transition-colors flex items-center gap-1",
                  tabMode === "STORAGE"
                    ? "border-sam-accent text-sam-accent"
                    : "border-transparent text-sam-ink-muted hover:text-sam-ink-primary"
                )}
              >
                <HardDrive className="w-3.5 h-3.5" />
                Arquivos
              </button>
              <button
                type="button"
                onClick={() => setTabMode("NEW")}
                className={cn(
                  "px-3 py-1.5 border-b-2 font-medium transition-colors flex items-center gap-1",
                  tabMode === "NEW"
                    ? "border-sam-accent text-sam-accent"
                    : "border-transparent text-sam-ink-muted hover:text-sam-ink-primary"
                )}
              >
                <Plus className="w-3.5 h-3.5" />
                Novo
              </button>
            </div>

            <div className="p-4 max-h-[75vh] overflow-y-auto">
              {tabMode === "STORAGE" && <SamStorageSettingsPanel />}

              {tabMode === "LIST" && (
                <div className="space-y-2">
                  <p className="text-[11px] text-sam-ink-muted mb-2">
                    {cloudEnabled ? (
                      <>
                        Seus cofres ficam sincronizados na nuvem com sua conta
                        Google (Firebase Firestore).
                      </>
                    ) : (
                      <>
                        Cada cofre salva automaticamente suas pastas, arquivos{" "}
                        <code>.md</code> e quadros <code>.canvas</code> em{" "}
                        <code>X:\sam\Cofres</code>.
                      </>
                    )}
                  </p>
                  {vaultsMeta.map((vm) => (
                    <div
                      key={vm.id}
                      onClick={() => {
                        switchVault(vm.id);
                        setVaultSwitcherOpen(false);
                      }}
                      className={cn(
                        "p-2.5 rounded-sam-md border flex items-center justify-between cursor-pointer transition-colors",
                        vm.id === activeVaultId
                          ? "border-sam-accent bg-sam-accent-soft/50"
                          : "border-sam-border bg-sam-surface hover:bg-sam-subtle"
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-7 h-7 rounded-sam-sm bg-sam-subtle/80 flex items-center justify-center text-sam-ink-primary shrink-0">
                          <SamVaultIcon icon={vm.icon} className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-sam-ink-primary truncate">
                            {vm.name}
                          </div>
                          <div className="text-[10px] text-sam-ink-muted truncate">
                            {cloudEnabled
                              ? "Sincronizado na nuvem (Firebase)"
                              : vm.diskPath || `X:\\sam\\Cofres\\${vm.name}`}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {vm.id === activeVaultId && (
                          <Check className="w-4 h-4 text-sam-accent" />
                        )}
                        {vaultsMeta.length > 1 && vm.id !== activeVaultId && (
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              const ok = await samConfirm({
                                title: `Remover cofre "${vm.name}"?`,
                                message:
                                  "O cofre será removido da sua lista. Você poderá desfazer esta ação com Ctrl+Z logo em seguida.",
                                confirmLabel: "Remover cofre",
                                danger: true,
                              });
                              if (ok) {
                                deleteVault(vm.id);
                              }
                            }}
                            className="p-1 text-sam-ink-faint hover:text-sam-danger"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}

                  {/* Backup Completo .zip, Restauração e Importação em Lote (.md / .csv) */}
                  <div className="pt-3 mt-2 border-t border-sam-border space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted">
                      Backup do Cofre & Importação em Lote
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const st = useWorkspaceStore.getState();
                          const activeSnap =
                            st.vaultSnapshots[st.activeVaultId] ?? {
                              workspace: st.workspace,
                              currentUserId: st.currentUserId,
                              users: st.users,
                              teamspaces: st.teamspaces,
                              pages: st.pages,
                              blocks: st.blocks,
                              syncedContainers: st.syncedContainers,
                              databases: st.databases,
                              properties: st.properties,
                              cellValues: st.cellValues,
                              views: st.views,
                              canvases: st.canvases,
                              comments: st.comments,
                              versions: st.versions,
                              reminders: st.reminders,
                              ragChunks: [],
                              aiConversations: st.aiConversations,
                            };
                          const liveSnap = {
                            ...activeSnap,
                            pages: st.pages,
                            blocks: st.blocks,
                            canvases: st.canvases,
                            databases: st.databases,
                            properties: st.properties,
                            views: st.views,
                            cellValues: st.cellValues,
                            comments: st.comments,
                            versions: st.versions,
                            reminders: st.reminders,
                            syncedContainers: st.syncedContainers,
                            aiConversations: st.aiConversations,
                          };
                          const blob = buildVaultBackupZip(liveSnap);
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          const slug = (st.workspace.name || "sam-cofre")
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/gi, "-");
                          const today = new Date().toISOString().slice(0, 10);
                          a.href = url;
                          a.download = `sam-backup-${slug}-${today}.zip`;
                          a.click();
                          URL.revokeObjectURL(url);
                          showToast("Backup .zip do cofre baixado!");
                        }}
                        className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sam-md bg-sam-surface border border-sam-border hover:border-sam-accent text-sam-ink-primary font-medium transition-colors"
                      >
                        <Archive className="w-3.5 h-3.5 text-sam-accent" />
                        <span>Exportar .zip</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => backupRestoreInputRef.current?.click()}
                        className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sam-md bg-sam-surface border border-sam-border hover:border-sam-accent text-sam-ink-primary font-medium transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5 text-sam-accent" />
                        <span>Restaurar .zip</span>
                      </button>
                      <input
                        ref={backupRestoreInputRef}
                        type="file"
                        accept=".zip,.json"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          try {
                            const { snapshot, vaultName } =
                              await parseVaultBackupFile(file);
                            restoreVaultFromBackup({
                              snapshot,
                              vaultName,
                              mode: "NEW_VAULT",
                            });
                            setVaultSwitcherOpen(false);
                          } catch (err) {
                            showToast(
                              err instanceof Error
                                ? err.message
                                : "Não foi possível ler o backup."
                            );
                          }
                        }}
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => batchImportInputRef.current?.click()}
                      className="w-full flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sam-md border border-dashed border-sam-borderStrong hover:border-sam-accent text-sam-ink-secondary hover:text-sam-accent transition-colors"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      <span>Importar vários .md (Obsidian) ou Planilhas .csv</span>
                    </button>
                    <input
                      ref={batchImportInputRef}
                      type="file"
                      multiple
                      accept=".md,.markdown,.txt,.csv"
                      className="hidden"
                      onChange={async (e) => {
                        const files = Array.from(e.target.files ?? []);
                        e.target.value = "";
                        if (files.length === 0) return;
                        let notes = 0;
                        let dbs = 0;
                        for (let i = 0; i < files.length; i++) {
                          const f = files[i];
                          const text = await f.text();
                          const lower = f.name.toLowerCase();
                          const base = f.name.replace(/\.[^.]+$/, "");
                          if (lower.endsWith(".csv")) {
                            const parsed = parseCsvForDatabase(text);
                            if (parsed.columns.length > 0) {
                              importCsvAsDatabase({
                                title: base,
                                columns: parsed.columns,
                                rows: parsed.rows,
                              });
                              dbs++;
                            }
                          } else {
                            const { title, blocks } = parseMarkdownToBlocks(
                              text,
                              "temp",
                              currentUserId
                            );
                            importBlocksIntoNewPage(
                              lower.endsWith(".md") || lower.endsWith(".markdown")
                                ? title
                                : base,
                              blocks,
                              null,
                              { navigate: i === files.length - 1 }
                            );
                            notes++;
                          }
                        }
                        showToast(
                          `Importação concluída: ${notes} nota(s)${dbs > 0 ? ` e ${dbs} coleção(ões) .csv` : ""}!`
                        );
                        setVaultSwitcherOpen(false);
                      }}
                    />
                  </div>
                </div>
              )}

              {tabMode === "OPEN_FOLDER" && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!externalFolderPath.trim()) return;
                    setLoadingFolder(true);
                    setFolderStatus(null);
                    const res = await openExternalDiskFolderAsVault({
                      folderPath: externalFolderPath.trim(),
                      vaultName: externalName.trim() || undefined,
                      icon: "folder",
                    });
                    setLoadingFolder(false);
                    if (!res.ok) {
                      setFolderStatus(res.error || "Erro ao ler pasta.");
                    }
                  }}
                  className="space-y-3"
                >
                  <p className="text-sam-ink-secondary leading-relaxed">
                    Tem uma pasta com notas <code>.md</code> e quadros{" "}
                    <code>.canvas</code> (como um cofre do Obsidian)? Informe o
                    caminho dela abaixo para abrir tudo no SAM com o Chatbot de
                    IA conectado!
                  </p>
                  <div>
                    <label className="block text-[11px] font-medium text-sam-ink-secondary mb-1">
                      Caminho da Pasta no Computador (preferencialmente no Disco X:)
                    </label>
                    <input
                      type="text"
                      value={externalFolderPath}
                      onChange={(e) => setExternalFolderPath(e.target.value)}
                      placeholder="Ex: X:\MinhasNotas"
                      className="w-full rounded-sam-sm bg-sam-surface border border-sam-border px-3 py-2 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-sam-ink-secondary mb-1">
                      Apelido do Cofre (opcional)
                    </label>
                    <input
                      type="text"
                      value={externalName}
                      onChange={(e) => setExternalName(e.target.value)}
                      placeholder="Ex: Meu Segundo Cérebro"
                      className="w-full rounded-sam-sm bg-sam-surface border border-sam-border px-3 py-2 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                    />
                  </div>

                  {folderStatus && (
                    <div className="p-2 rounded bg-rose-500/10 border border-rose-500/30 text-rose-500 text-[11px]">
                      {folderStatus}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loadingFolder}
                    className="w-full py-2 rounded-sam-sm bg-sam-accent text-white font-semibold hover:bg-sam-accent-hover flex items-center justify-center gap-2"
                  >
                    <FolderSync className="w-4 h-4" />
                    {loadingFolder
                      ? "Lendo notas .md e indexando IA..."
                      : "Abrir Pasta como Cofre"}
                  </button>
                </form>
              )}

              {tabMode === "NEW" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newVaultName.trim()) return;
                    createVault({
                      name: newVaultName.trim(),
                      icon: newVaultIcon,
                    });
                    setNewVaultName("");
                    setVaultSwitcherOpen(false);
                  }}
                  className="space-y-3"
                >
                  <div>
                    <label className="block text-[11px] font-medium text-sam-ink-secondary mb-1.5">
                      Ícone
                    </label>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {VAULT_ICONS.map((ic) => (
                        <button
                          key={ic}
                          type="button"
                          onClick={() => setNewVaultIcon(ic)}
                          className={cn(
                            "w-8 h-8 rounded-sam-sm flex items-center justify-center border transition-colors",
                            newVaultIcon === ic
                              ? "border-sam-accent bg-sam-accent-soft text-sam-accent"
                              : "border-sam-border bg-sam-surface text-sam-ink-secondary hover:text-sam-ink-primary"
                          )}
                        >
                          <SamVaultIcon icon={ic} className="w-4 h-4" />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-sam-ink-secondary mb-1">
                      Nome do Novo Cofre
                    </label>
                    <input
                      type="text"
                      autoFocus
                      value={newVaultName}
                      onChange={(e) => setNewVaultName(e.target.value)}
                      placeholder="Ex: Estudos, Diário, Projetos..."
                      className="w-full rounded-sam-sm bg-sam-surface border border-sam-border px-3 py-2 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2 rounded-sam-sm bg-sam-accent text-white font-semibold hover:bg-sam-accent-hover"
                  >
                    {cloudEnabled
                      ? "Criar Novo Cofre na Nuvem"
                      : "Criar Cofre em X:\\sam\\Cofres"}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function RibbonBtn({
  icon,
  label,
  active,
  highlightAi,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  highlightAi?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      className={cn(
        "w-8 h-8 rounded-sam-sm flex items-center justify-center transition-colors",
        highlightAi && active
          ? "bg-sam-ai text-white shadow-xs"
          : highlightAi
            ? "text-sam-ai hover:bg-sam-ai-soft"
            : active
              ? "bg-sam-accent-soft text-sam-accent"
              : "text-sam-ink-muted hover:bg-sam-subtle hover:text-sam-ink-primary"
      )}
    >
      {icon}
    </button>
  );
}
