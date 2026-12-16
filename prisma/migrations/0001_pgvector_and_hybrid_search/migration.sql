-- ============================================================================
-- SAM — Migração Complementar PostgreSQL 16 + pgvector + Busca Híbrida (RRF)
-- Ativa extensões, cria índices HNSW / GIN / Trigram, trigger automático de
-- tsvector (Português + Inglês sem acentos) e função SQL de Busca Híbrida
-- com suporte nativo aos 3 escopos do Agente de IA (Workspace, Subárvore de
-- Página e Banco de Dados Específico), ignorando páginas na Lixeira.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Configuração de dicionário sem acentos para busca léxica multilíngue
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_ts_config WHERE cfgname = 'sam_pt_unaccent'
  ) THEN
    CREATE TEXT SEARCH CONFIGURATION sam_pt_unaccent ( COPY = portuguese );
    ALTER TEXT SEARCH CONFIGURATION sam_pt_unaccent
      ALTER MAPPING FOR hword, hword_part, word
      WITH unaccent, portuguese_stem;
  END IF;
END
$$;

-- 1. Índice Vetorial HNSW (Cosine Distance) em embedding_chunks
CREATE INDEX IF NOT EXISTS idx_embedding_chunks_hnsw_cosine
  ON embedding_chunks
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- 2. Índice Léxico GIN em embedding_chunks.searchVector
CREATE INDEX IF NOT EXISTS idx_embedding_chunks_search_vector_gin
  ON embedding_chunks
  USING gin ("searchVector");

-- 3. Índices Trigram GIN para Busca Instantânea Ctrl+K em títulos e blocos
CREATE INDEX IF NOT EXISTS idx_pages_title_trgm
  ON pages
  USING gin (title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_blocks_plain_text_trgm
  ON blocks
  USING gin ("plainText" gin_trgm_ops);

-- 4. Trigger para manter searchVector atualizado automaticamente ao inserir/editar chunks
CREATE OR REPLACE FUNCTION sam_update_embedding_chunk_tsvector()
RETURNS trigger AS $$
BEGIN
  NEW."searchVector" :=
    setweight(to_tsvector('sam_pt_unaccent', coalesce(NEW."headingBreadcrumb", '')), 'A') ||
    setweight(to_tsvector('sam_pt_unaccent', coalesce(NEW.content, '')), 'B');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_embedding_chunks_tsvector ON embedding_chunks;
CREATE TRIGGER trg_embedding_chunks_tsvector
  BEFORE INSERT OR UPDATE OF content, "headingBreadcrumb"
  ON embedding_chunks
  FOR EACH ROW
  EXECUTE FUNCTION sam_update_embedding_chunk_tsvector();

-- 5. Função SQL de Busca Híbrida (Semântica Vetorial + Palavras-Chave via Reciprocal Rank Fusion)
-- Filtra estritamente por workspaceId, exclui itens na lixeira e respeita o escopo:
--   p_scope_type = 'WORKSPACE'    -> todo o workspace
--   p_scope_type = 'PAGE_SUBTREE' -> página atual + todas as subpáginas (via ancestryPath)
--   p_scope_type = 'DATABASE'     -> apenas itens do banco de dados p_scope_database_id
CREATE OR REPLACE FUNCTION sam_hybrid_rag_search(
  p_workspace_id TEXT,
  p_query_text TEXT,
  p_query_embedding vector(1536),
  p_scope_type TEXT DEFAULT 'WORKSPACE',
  p_scope_page_id TEXT DEFAULT NULL,
  p_scope_ancestry_prefix TEXT DEFAULT NULL,
  p_scope_database_id TEXT DEFAULT NULL,
  p_match_count INT DEFAULT 12,
  p_rrf_k INT DEFAULT 60
)
RETURNS TABLE (
  chunk_id TEXT,
  page_id TEXT,
  page_title TEXT,
  block_id TEXT,
  database_id TEXT,
  heading_breadcrumb TEXT,
  content TEXT,
  semantic_similarity FLOAT,
  lexical_rank FLOAT,
  hybrid_rrf_score FLOAT
)
LANGUAGE sql
STABLE
AS $$
  WITH scoped_chunks AS (
    SELECT
      ec.id,
      ec."pageId",
      p.title AS page_title,
      ec."blockId",
      ec."databaseId",
      ec."headingBreadcrumb",
      ec.content,
      ec.embedding,
      ec."searchVector"
    FROM embedding_chunks ec
    INNER JOIN pages p ON p.id = ec."pageId"
    WHERE ec."workspaceId" = p_workspace_id
      AND p."isInTrash" = FALSE
      AND (
        p_scope_type = 'WORKSPACE'
        OR (
          p_scope_type = 'PAGE_SUBTREE'
          AND (
            ec."pageId" = p_scope_page_id
            OR (p_scope_ancestry_prefix IS NOT NULL AND ec."ancestryPath" LIKE (p_scope_ancestry_prefix || '%'))
          )
        )
        OR (
          p_scope_type = 'DATABASE'
          AND ec."databaseId" = p_scope_database_id
        )
      )
  ),
  semantic_search AS (
    SELECT
      sc.id,
      (1.0 - (sc.embedding <=> p_query_embedding))::FLOAT AS similarity,
      ROW_NUMBER() OVER (ORDER BY sc.embedding <=> p_query_embedding ASC) AS sem_rank
    FROM scoped_chunks sc
    WHERE sc.embedding IS NOT NULL
    ORDER BY sc.embedding <=> p_query_embedding ASC
    LIMIT p_match_count * 3
  ),
  lexical_search AS (
    SELECT
      sc.id,
      ts_rank_cd(sc."searchVector", websearch_to_tsquery('sam_pt_unaccent', p_query_text))::FLOAT AS lex_score,
      ROW_NUMBER() OVER (
        ORDER BY ts_rank_cd(sc."searchVector", websearch_to_tsquery('sam_pt_unaccent', p_query_text)) DESC
      ) AS lex_rank
    FROM scoped_chunks sc
    WHERE sc."searchVector" @@ websearch_to_tsquery('sam_pt_unaccent', p_query_text)
    ORDER BY lex_score DESC
    LIMIT p_match_count * 3
  ),
  fused AS (
    SELECT
      COALESCE(s.id, l.id) AS id,
      COALESCE(s.similarity, 0.0) AS semantic_similarity,
      COALESCE(l.lex_score, 0.0) AS lexical_rank,
      (
        COALESCE(1.0 / (p_rrf_k + s.sem_rank), 0.0) * 0.65 +
        COALESCE(1.0 / (p_rrf_k + l.lex_rank), 0.0) * 0.35
      )::FLOAT AS hybrid_rrf_score
    FROM semantic_search s
    FULL OUTER JOIN lexical_search l ON s.id = l.id
  )
  SELECT
    sc.id AS chunk_id,
    sc."pageId" AS page_id,
    sc.page_title,
    sc."blockId" AS block_id,
    sc."databaseId" AS database_id,
    sc."headingBreadcrumb" AS heading_breadcrumb,
    sc.content,
    f.semantic_similarity,
    f.lexical_rank,
    f.hybrid_rrf_score
  FROM fused f
  INNER JOIN scoped_chunks sc ON sc.id = f.id
  ORDER BY f.hybrid_rrf_score DESC
  LIMIT p_match_count;
$$;
