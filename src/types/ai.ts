/**
 * Contratos fortemente tipados para o Motor de IA Nativo do SAM:
 * Pipeline RAG (pgvector + RRF Híbrido), Escopos de Consulta, Citações Clicáveis,
 * Comandos do Assistente Inline e Function Calling com Confirmação do Usuário.
 */

export type RagQueryScope =
  | { type: "WORKSPACE"; workspaceId: string }
  | {
      type: "PAGE_SUBTREE";
      workspaceId: string;
      pageId: string;
      ancestryPrefix: string;
    }
  | { type: "DATABASE"; workspaceId: string; databaseId: string };

export interface RetrievedRagChunk {
  chunkId: string;
  pageId: string;
  pageTitle: string;
  blockId: string | null;
  databaseId: string | null;
  headingBreadcrumb: string | null;
  content: string;
  semanticSimilarity: number;
  lexicalRank: number;
  hybridRrfScore: number;
}

export interface GroundedCitationLink {
  citationIndex: number;
  pageId: string;
  pageTitle: string;
  blockId?: string | null;
  href: string;
  quoteSnippet: string;
  score: number;
}

export type InlineAiCommand =
  | { action: "SUMMARIZE_PAGE" }
  | { action: "EXTRACT_TODOS" }
  | {
      action: "REWRITE_TONE";
      tone: "PROFESSIONAL" | "CONCISE" | "FRIENDLY" | "ACADEMIC" | "DIRECT";
    }
  | { action: "FIX_GRAMMAR" }
  | { action: "TRANSLATE"; targetLanguage: string }
  | { action: "CONTINUE_WRITING" }
  | { action: "DRAFT_WITH_RAG_CONTEXT"; prompt: string };

export interface PendingWorkspaceToolProposal {
  actionId: string;
  toolName:
    | "CREATE_PAGE"
    | "APPEND_BLOCKS"
    | "CREATE_DATABASE_ITEM"
    | "UPDATE_DATABASE_ITEM"
    | "STRUCTURE_SUMMARY_PAGE";
  previewSummary: string;
  arguments: Record<string, unknown>;
  requiresUserConfirmation: true;
}
