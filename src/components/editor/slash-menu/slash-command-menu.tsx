"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  CheckSquare,
  ChevronRightSquare,
  Code2,
  Columns2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Globe,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  List,
  ListOrdered,
  ListTree,
  MessageSquareQuote,
  Minus,
  Music,
  Paperclip,
  Play,
  RefreshCw,
  Sigma,
  Sparkles,
  Table,
  Type,
  Video,
  Zap,
} from "lucide-react";
import type { BlockType } from "@/types/workspace";
import { cn } from "@/lib/utils/cn";

export interface SlashMenuItem {
  id: string;
  type: BlockType | "AI_INLINE" | "SYNCED_EXISTING";
  label: string;
  description: string;
  category: string;
  keywords: string;
  icon: React.ReactNode;
}

export const SLASH_MENU_ITEMS: SlashMenuItem[] = [
  {
    id: "ai_inline",
    type: "AI_INLINE",
    label: "Pedir ajuda ao Assistente IA",
    description: "Resumir nota, criar checklist, revisar texto ou traduzir",
    category: "Assistente Inteligente",
    keywords: "ia ai resumir tarefas traduzir escrever ajuda",
    icon: <Sparkles className="w-4 h-4 text-sam-ai" />,
  },
  // Texto e Títulos (H1–H6)
  {
    id: "paragraph",
    type: "PARAGRAPH",
    label: "Texto comum",
    description: "Parágrafo normal de anotação",
    category: "Texto e Títulos",
    keywords: "texto paragrafo normal",
    icon: <Type className="w-4 h-4" />,
  },
  {
    id: "h1",
    type: "HEADING_1",
    label: "Título 1 (Principal)",
    description: "Título bem grande de abertura (# )",
    category: "Texto e Títulos",
    keywords: "h1 titulo 1 grande",
    icon: <Heading1 className="w-4 h-4" />,
  },
  {
    id: "h2",
    type: "HEADING_2",
    label: "Título 2 (Seção)",
    description: "Subtítulo médio para dividir assuntos (## )",
    category: "Texto e Títulos",
    keywords: "h2 titulo 2 medio",
    icon: <Heading2 className="w-4 h-4" />,
  },
  {
    id: "h3",
    type: "HEADING_3",
    label: "Título 3 (Tópico)",
    description: "Subtítulo compacto (### )",
    category: "Texto e Títulos",
    keywords: "h3 titulo 3 pequeno",
    icon: <Heading3 className="w-4 h-4" />,
  },
  {
    id: "h4",
    type: "HEADING_4",
    label: "Título 4",
    description: "Subtópico nível 4 (#### )",
    category: "Texto e Títulos",
    keywords: "h4 titulo 4",
    icon: <Type className="w-4 h-4 font-bold" />,
  },
  {
    id: "h5",
    type: "HEADING_5",
    label: "Título 5",
    description: "Subtópico nível 5 (##### )",
    category: "Texto e Títulos",
    keywords: "h5 titulo 5",
    icon: <Type className="w-3.5 h-3.5 font-semibold" />,
  },
  {
    id: "h6",
    type: "HEADING_6",
    label: "Título 6",
    description: "Subtópico discreto nível 6 (###### )",
    category: "Texto e Títulos",
    keywords: "h6 titulo 6",
    icon: <Type className="w-3 h-3" />,
  },

  // Listas e Estrutura Visual
  {
    id: "task",
    type: "TASK_ITEM",
    label: "Checklist (Lista de Tarefas)",
    description: "Caixinhas para marcar o que já foi feito",
    category: "Listas e Organização",
    keywords: "tarefa checklist todo caixa",
    icon: <CheckSquare className="w-4 h-4 text-sam-accent" />,
  },
  {
    id: "bullet",
    type: "BULLETED_LIST_ITEM",
    label: "Lista com Marcadores",
    description: "Tópicos simples com bolinhas",
    category: "Listas e Organização",
    keywords: "lista marcadores topicos",
    icon: <List className="w-4 h-4" />,
  },
  {
    id: "number",
    type: "NUMBERED_LIST_ITEM",
    label: "Lista Numerada",
    description: "Passos numerados (1, 2, 3...)",
    category: "Listas e Organização",
    keywords: "lista numerada passos ordem",
    icon: <ListOrdered className="w-4 h-4" />,
  },
  {
    id: "callout",
    type: "CALLOUT",
    label: "Caixa de Destaque (Callout)",
    description: "Destaque um aviso, dica ou lembrete com ícone e cor",
    category: "Listas e Organização",
    keywords: "callout destaque caixa aviso dica cor",
    icon: <Zap className="w-4 h-4 text-amber-500" />,
  },
  {
    id: "toggle",
    type: "TOGGLE",
    label: "Seção Recolhível (Toggle)",
    description: "Esconda ou mostre detalhes clicando na setinha",
    category: "Listas e Organização",
    keywords: "toggle recolhivel esconder expandir secao",
    icon: <ChevronRightSquare className="w-4 h-4" />,
  },
  {
    id: "quote",
    type: "QUOTE",
    label: "Citação",
    description: "Destaque uma frase de livro ou pensamento",
    category: "Listas e Organização",
    keywords: "citacao frase livro",
    icon: <MessageSquareQuote className="w-4 h-4" />,
  },
  {
    id: "divider",
    type: "DIVIDER",
    label: "Linha Divisória",
    description: "Separa visualmente duas partes da nota",
    category: "Listas e Organização",
    keywords: "divisor linha separar",
    icon: <Minus className="w-4 h-4" />,
  },
  {
    id: "columns",
    type: "COLUMN_LIST",
    label: "Duas Colunas Lado a Lado",
    description: "Organize textos lado a lado na página",
    category: "Listas e Organização",
    keywords: "colunas lado dividir",
    icon: <Columns2 className="w-4 h-4 text-sam-accent" />,
  },
  {
    id: "table",
    type: "SIMPLE_TABLE",
    label: "Tabela Simples",
    description: "Tabela rápida de linhas e colunas",
    category: "Listas e Organização",
    keywords: "tabela grade linhas colunas",
    icon: <Table className="w-4 h-4" />,
  },

  // Mídia e Incorporação
  {
    id: "image",
    type: "IMAGE",
    label: "Imagem ou Foto",
    description: "Envie do computador ou cole um link de imagem",
    category: "Mídia e Arquivos",
    keywords: "imagem foto figura",
    icon: <ImageIcon className="w-4 h-4 text-emerald-500" />,
  },
  {
    id: "pdf",
    type: "PDF_EMBED",
    label: "Documento PDF",
    description: "Leia um PDF diretamente dentro da sua anotação",
    category: "Mídia e Arquivos",
    keywords: "pdf documento apostila livro",
    icon: <FileText className="w-4 h-4 text-rose-500" />,
  },
  {
    id: "audio",
    type: "AUDIO",
    label: "Áudio / Gravação",
    description: "Insira um arquivo de voz ou música com player",
    category: "Mídia e Arquivos",
    keywords: "audio som musica voz mp3",
    icon: <Music className="w-4 h-4 text-violet-500" />,
  },
  {
    id: "video",
    type: "VIDEO",
    label: "Vídeo",
    description: "Envie um vídeo ou cole o endereço para assistir aqui",
    category: "Mídia e Arquivos",
    keywords: "video filme aula mp4",
    icon: <Video className="w-4 h-4 text-amber-500" />,
  },
  {
    id: "bookmark",
    type: "WEB_BOOKMARK",
    label: "Cartão de Link Externo",
    description: "Salve um site com cartão visual clicável",
    category: "Mídia e Arquivos",
    keywords: "link site externo bookmark pagina web",
    icon: <Bookmark className="w-4 h-4 text-sam-accent" />,
  },
  {
    id: "embed",
    type: "EMBED",
    label: "Incorporar Site / Vídeo da Web",
    description: "Exiba um quadro ou página externa dentro da nota",
    category: "Mídia e Arquivos",
    keywords: "embed incorporar youtube mapa",
    icon: <Globe className="w-4 h-4" />,
  },
  {
    id: "file",
    type: "FILE_ATTACHMENT",
    label: "Anexar Arquivo",
    description: "Guarde qualquer arquivo junto da nota",
    category: "Mídia e Arquivos",
    keywords: "arquivo anexo",
    icon: <Paperclip className="w-4 h-4" />,
  },
  {
    id: "inline_db",
    type: "INLINE_DATABASE",
    label: "Coleção / Planejador Visual",
    description: "Crie uma lista com Tabela, Kanban, Calendário e Gráficos",
    category: "Coleções & Ferramentas",
    keywords: "colecao planejador kanban calendario graficos database banco dados",
    icon: <FileSpreadsheet className="w-4 h-4 text-sam-accent" />,
  },
  {
    id: "code_block",
    type: "CODE_BLOCK",
    label: "Bloco de Código",
    description: "Código com realce de sintaxe por linguagem e botão copiar",
    category: "Coleções & Ferramentas",
    keywords: "codigo code programacao script js python html css json sql",
    icon: <Code2 className="w-4 h-4 text-sam-accent" />,
  },
  {
    id: "equation",
    type: "EQUATION_BLOCK",
    label: "Equação Matemática (LaTeX)",
    description: "Fórmulas científicas e matemáticas renderizadas com KaTeX",
    category: "Coleções & Ferramentas",
    keywords: "equacao matematica formula latex katex calculo",
    icon: <Sigma className="w-4 h-4 text-sam-accent" />,
  },
  {
    id: "toc",
    type: "TABLE_OF_CONTENTS",
    label: "Sumário Automático",
    description: "Índice clicável gerado automaticamente a partir dos Títulos",
    category: "Coleções & Ferramentas",
    keywords: "sumario indice toc titulos navegacao",
    icon: <ListTree className="w-4 h-4 text-sam-accent" />,
  },
  {
    id: "synced_block",
    type: "SYNCED_BLOCK_SOURCE",
    label: "Bloco Sincronizado (Espelhado)",
    description: "Edite em um lugar e atualize em várias notas ao mesmo tempo",
    category: "Coleções & Ferramentas",
    keywords: "sincronizado espelhado synced reutilizar bloco",
    icon: <RefreshCw className="w-4 h-4 text-sam-ai" />,
  },
  {
    id: "toggle_h2",
    type: "TOGGLE_HEADING_2",
    label: "Título Recolhível",
    description: "Título grande que abre e fecha os blocos dentro dele",
    category: "Coleções & Ferramentas",
    keywords: "titulo recolhivel toggle heading secao",
    icon: <ChevronRightSquare className="w-4 h-4 text-sam-accent" />,
  },
  {
    id: "automation_btn",
    type: "AUTOMATION_BUTTON",
    label: "Botão de Ação Rápida",
    description: "Botão clicável que insere modelos/blocos automaticamente",
    category: "Coleções & Ferramentas",
    keywords: "botao automacao acao rapida modelo template",
    icon: <Play className="w-4 h-4 text-sam-accent" />,
  },
  {
    id: "subpage",
    type: "SUBPAGE",
    label: "Subnota (Página Filha)",
    description: "Cria uma nova nota vinculada dentro desta página",
    category: "Coleções & Ferramentas",
    keywords: "subnota subpagina filha nova pagina",
    icon: <FilePlus2 className="w-4 h-4 text-sam-accent" />,
  },
];

interface SlashMenuProps {
  query: string;
  onSelect: (item: SlashMenuItem) => void;
  onClose: () => void;
}

export function SlashCommandMenu({ query, onSelect, onClose }: SlashMenuProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return SLASH_MENU_ITEMS;
    return SLASH_MENU_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && filtered[activeIndex]) {
        e.preventDefault();
        e.stopPropagation();
        onSelect(filtered[activeIndex]);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [activeIndex, filtered, onClose, onSelect]);

  useEffect(() => {
    itemRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <div className="mt-1.5 w-80 max-w-[calc(100vw-32px)] max-h-80 overflow-y-auto rounded-sam-lg bg-sam-elevated border border-sam-border shadow-sam-float p-1.5 z-50 animate-sam-spring-in">
      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted flex items-center justify-between">
        <span>O que deseja inserir?</span>
        <span>↑↓ Enter</span>
      </div>

      {filtered.length === 0 ? (
        <div className="py-6 text-center text-xs text-sam-ink-muted">
          Nenhuma opção encontrada para &ldquo;{query}&rdquo;
        </div>
      ) : (
        filtered.map((item, idx) => {
          const prevCat = idx > 0 ? filtered[idx - 1].category : null;
          return (
            <React.Fragment key={item.id}>
              {item.category !== prevCat && (
                <div className="px-2 pt-2 pb-1 text-[10px] font-semibold text-sam-ink-faint uppercase">
                  {item.category}
                </div>
              )}
              <button
                ref={(node) => {
                  itemRefs.current[idx] = node;
                }}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect(item);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={cn(
                  "w-full text-left px-2.5 py-1.5 rounded-sam-sm flex items-center gap-2.5 transition-colors",
                  idx === activeIndex
                    ? "bg-sam-accent-soft text-sam-ink-primary"
                    : "hover:bg-sam-subtle text-sam-ink-secondary"
                )}
              >
                <div className="w-7 h-7 rounded-sam-sm bg-sam-surface border border-sam-border flex items-center justify-center shrink-0">
                  {item.icon}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">{item.label}</div>
                  <div className="text-[10px] text-sam-ink-muted truncate">
                    {item.description}
                  </div>
                </div>
              </button>
            </React.Fragment>
          );
        })
      )}
    </div>
  );
}
