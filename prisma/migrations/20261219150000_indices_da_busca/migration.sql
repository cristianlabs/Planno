-- Busca por trecho de texto com índices de trigramas (pg_trgm). A regra de comparação é a mesma
-- de fold() em src/lib/search.ts: sem acentos e em minúsculas. Se uma mudar, a outra muda junto.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE FUNCTION planno_fold(t text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
    RETURN lower(translate(normalize(t), 'ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöùúûüýÿ', 'AAAAAACEEEEIIIINOOOOOUUUUYaaaaaaceeeeiiiinooooouuuuyy'));

-- Todo o texto de um documento do editor, emendado, para buscar no corpo das páginas.
CREATE FUNCTION planno_page_text(content jsonb) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
    RETURN (SELECT string_agg(t #>> '{}', '') FROM jsonb_path_query(content, 'strict $.**.text') t);

CREATE INDEX "pages_title_busca" ON "pages" USING gin (planno_fold("title") gin_trgm_ops);
-- O texto da página, já sem acentos, fica guardado: conferir um resultado não precisa refazer a conta.
-- Um gatilho o mantém em dia a cada gravação, sem o app precisar cuidar disso.
ALTER TABLE "blocks" ADD COLUMN "search_text" text;

CREATE FUNCTION planno_block_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.search_text := planno_fold(planno_page_text(NEW.content));
    RETURN NEW;
END $$;

CREATE TRIGGER "blocks_search_text" BEFORE INSERT OR UPDATE OF "content" ON "blocks"
    FOR EACH ROW EXECUTE FUNCTION planno_block_search_text();

UPDATE "blocks" SET "search_text" = planno_fold(planno_page_text("content"));
CREATE INDEX "blocks_texto_busca" ON "blocks" USING gin ("search_text" gin_trgm_ops) WHERE "type" = 'TEXT';
CREATE INDEX "database_values_busca" ON "database_values" USING gin (planno_fold("value" #>> '{}') gin_trgm_ops) WHERE jsonb_typeof("value") = 'string';
CREATE INDEX "checklist_items_busca" ON "checklist_items" USING gin (planno_fold("text") gin_trgm_ops);
CREATE INDEX "calendar_events_titulo_busca" ON "calendar_events" USING gin (planno_fold("title") gin_trgm_ops);
CREATE INDEX "calendar_events_descricao_busca" ON "calendar_events" USING gin (planno_fold(coalesce("description", '')) gin_trgm_ops);
CREATE INDEX "comments_busca" ON "comments" USING gin (planno_fold("body") gin_trgm_ops);
