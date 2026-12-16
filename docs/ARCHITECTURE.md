# SAM — Arquitetura de Software & Especificação Técnica (Fase 1)

> **Diretriz de Armazenamento:** Todo o código-fonte, dependências, caches (`.cache/`), uploads (`.data/uploads/`) e volumes do PostgreSQL + `pgvector` (`.data/postgres/`) residem exclusivamente em `X:\sam`, garantindo **consumo zero no Disco `C:`**.

---

## 1. Identidade Original & Design System (`SAM`)

- **Conceito da Marca:** **SAM** (*Structured Adaptive Mind*) une três dimensões de trabalho intelectual representadas em seu logotipo geométrico isométrico original (`src/components/brand/sam-logo.tsx`):
  1. **Estrutura Modular de Blocos** (*Prism Cobalt* — `hsl(245, 86%, 60%)`)
  2. **Grafo Relacional & Wiki** (*Mineral Ink*)
  3. **Memória Vetorial & Agente de IA** (*Veridian Pulse* — `hsl(174, 84%, 36%)`)
- **Tipografia Tripla Configurável por Página:**
  - `Sans`: **Geist / Inter** (interface e páginas modernas)
  - `Serif`: **Newsreader** (escrita editorial e documentação longa)
  - `Mono`: **JetBrains Mono** (documentação técnica, blocos de código e fórmulas)
- **Ícones:** Exclusivamente `lucide-react` (open-source ISC).

---

## 2. Arquitetura de Alto Nível

```mermaid
flowchart TB
    subgraph Client["Frontend Next.js 15 (App Router) + Tailwind CSS"]
        UI["Shell & Sidebar Árvore Infinita + Ctrl+K"]
        Editor["Editor de Blocos TipTap + Yjs CRDT + @dnd-kit"]
        DBViews["Motor de Views: Tabela, Kanban, Timeline, Calendário, Lista, Galeria"]
        AIPanel["Painel Agente IA (Ctrl+J) + Assistente Inline + Citações"]
    end

    subgraph Realtime["Camada Colaborativa Tempo Real"]
        Hocus["Servidor WebSocket Yjs / Hocuspocus"]
        SubDoc["Subdocumentos Yjs p/ Blocos Sincronizados"]
    end

    subgraph Backend["Route Handlers & Serviços de Domínio (Next.js Server)"]
        BlockSync["Reconciliador Yjs AST -> Árvore Relacional de Blocos"]
        DBEngine["Motor Relacional: Filtros E/OU, Relações Bidirecionais, Rollups & Fórmulas"]
        RAGWorker["Pipeline RAG Incremental (Chunker Semântico + Hash Diff)"]
        AgentCore["Agente Vercel AI SDK (Streaming + Grounding Estrito + Human-in-the-Loop Tools)"]
    end

    subgraph Storage["Persistência Unificada em X:\sam\.data"]
        PG[("PostgreSQL 16 + Prisma ORM")]
        PGV[("pgvector HNSW (1536d) + GIN tsvector (Busca Híbrida RRF)")]
        FS[("Filesystem Local X:\sam\.data\uploads")]
    end

    Editor <-->|"WebSocket Binário CRDT"| Hocus
    Editor <--> SubDoc
    Hocus -->|"Debounce Persist"| BlockSync
    BlockSync --> PG
    BlockSync -->|"Enfileira Job"| RAGWorker
    UI --> Backend
    DBViews --> DBEngine --> PG
    RAGWorker -->|"Gera Embeddings"| PGV
    AIPanel <-->|"SSE Streaming"| AgentCore
    AgentCore <-->|"sam_hybrid_rag_search()"| PGV
    AgentCore -->|"Proposta AiToolAction"| PG
```

---

## 3. Decisões Arquiteturais Críticas

### 3.1 Persistência Híbrida do Editor (Yjs CRDT + Tabelas Relacionais `Block`)
Editores colaborativos puros salvam apenas um blob binário Yjs (`Uint8Array`), o que inviabiliza consultas SQL por bloco, citações clicáveis por `blockId`, extração automática de **Backlinks** e reindexação incremental no `pgvector`.
O **SAM** adota **Persistência Dual**:
1. **`CollabDocument` (`yjsState`)**: garante colaboração multiusuário sub-50ms sem conflitos e snapshots para histórico de versões (`PageVersion`).
2. **Reconciliação Transacional para `Block`**: a cada ciclo de persistência (debounce), o AST do documento atualiza apenas os blocos cujo `contentHash` (SHA-256) mudou, recalculando em cascata:
   - Grafo de `Backlink` (`[[` wiki-links, `@` menções e links de bloco);
   - Propagação de `SyncedBlockContainer` (*Blocos Sincronizados* entre múltiplas páginas);
   - Enfileiramento seletivo em `AiIndexingJob` apenas dos blocos alterados.

### 3.2 Unificação Página ⇔ Item de Banco de Dados Relacional
No SAM, **todo item de um `Database` é uma linha real na tabela `Page`** (`parentDatabaseId != null`):
- Herda automaticamente editor completo de blocos, capa, ícone, comentários inline, histórico de versões, favoritos, lixeira em lote (`trashBatchId`) e indexação RAG.
- Suporta **Bancos Inline**, **Página Inteira** e **Visualizações Vinculadas (`DatabaseView.isLinkedView = true`)** hospedadas em qualquer outra página do workspace com filtros, ordenações e agrupamentos próprios.
- Armazena células em `PagePropertyValue` com **colunas escalares tipadas e indexadas** (`numberValue`, `dateStart`, `dateEnd`, `optionId`, `booleanValue`, `textValue`) combinadas com tabelas de junção normalizadas (`DatabaseRelationEdge`, `PropertyValueOption`, `PropertyValueUser`, `PropertyValueAsset`), permitindo agregações SQL nativas de alta performance.

### 3.3 Pipeline RAG Híbrido (`pgvector` HNSW + `tsvector` RRF) e Grounding Estrito
- **Chunking Semântico Contextual**: cada chunk (`EmbeddingChunk`) armazena o `headingBreadcrumb` (ex.: `"Produto > Q4 > Metas"`), `workspaceId`, `pageId`, `databaseId`, `blockId` e `ancestryPath` (`/rootId/childId/`).
- **Escopo em Tempo `O(1)`**:
  - *Todo o Workspace*: `workspaceId = $1`
  - *Página Atual + Subpáginas*: `ancestryPath LIKE '/pageId/%'`
  - *Banco de Dados Específico*: `databaseId = $2`
- **Busca Híbrida Nativa no PostgreSQL**: a função SQL `sam_hybrid_rag_search` combina similaridade de cosseno via índice **HNSW** (`vector_cosine_ops`, peso `0.65`) com ranking léxico `ts_rank_cd` sem acentos em português (`sam_pt_unaccent`, peso `0.35`) usando **Reciprocal Rank Fusion (RRF)**.
- **Política Anti-Alucinação & Citações**: o prompt de sistema do agente impõe resposta **exclusiva com base nos chunks retornados**, emitindo aviso explícito caso a informação não conste nas notas e persistindo cada referência em `AiCitation` (`pageId` + `blockId` clicáveis).
- **Function Calling com Confirmação Humana**: ferramentas que modificam o workspace criam um registro `AiToolAction` com status `AWAITING_CONFIRMATION`, exigindo aprovação explícita do usuário na UI antes da execução transacional.
