-- Quadro ao vivo por partes: quem está com o quadro aberto recebe só os cards que mudaram desde a
-- versão que tem, e não o quadro inteiro (veja boardChanged em src/lib/board.ts).
--
-- changed_version: versão do quadro em que o card mudou pela última vez.
-- changed_pending: o card mudou e ainda não recebeu a versão. Os gatilhos abaixo marcam, e o
-- boardChanged troca a marca pela versão nova. Um card marcado sempre vai junto nas mudanças, então
-- nada se perde mesmo se a versão subir antes da gravação.
ALTER TABLE "database_rows" ADD COLUMN "changed_version" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "changed_pending" BOOLEAN NOT NULL DEFAULT false;

UPDATE "database_rows" r SET "changed_version" = d."version" FROM "databases" d WHERE d."id" = r."database_id";

CREATE INDEX "database_rows_changed_idx" ON "database_rows" ("database_id", "changed_version");
CREATE INDEX "database_rows_pending_idx" ON "database_rows" ("database_id") WHERE "changed_pending";

-- Card criado ou alterado (ordem, lixeira, repetição): fica marcado. A gravação da versão pelo
-- boardChanged é a única que não marca.
CREATE FUNCTION planno_card_touched() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.changed_version IS DISTINCT FROM OLD.changed_version THEN
        RETURN NEW;
    END IF;
    NEW.changed_pending := true;
    RETURN NEW;
END $$;

CREATE TRIGGER "database_rows_touched" BEFORE INSERT OR UPDATE ON "database_rows"
    FOR EACH ROW EXECUTE FUNCTION planno_card_touched();

-- Campos e checklist: marca os cards de que fazem parte, uma vez por comando.
CREATE FUNCTION planno_card_parts_touched() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        UPDATE "database_rows" SET "changed_pending" = true
        WHERE "id" IN (SELECT DISTINCT "row_id" FROM old_parts) AND NOT "changed_pending";
    ELSE
        UPDATE "database_rows" SET "changed_pending" = true
        WHERE "id" IN (SELECT DISTINCT "row_id" FROM new_parts) AND NOT "changed_pending";
    END IF;
    RETURN NULL;
END $$;

CREATE TRIGGER "database_values_inserted" AFTER INSERT ON "database_values"
    REFERENCING NEW TABLE AS new_parts FOR EACH STATEMENT EXECUTE FUNCTION planno_card_parts_touched();
CREATE TRIGGER "database_values_updated" AFTER UPDATE ON "database_values"
    REFERENCING NEW TABLE AS new_parts FOR EACH STATEMENT EXECUTE FUNCTION planno_card_parts_touched();
CREATE TRIGGER "database_values_deleted" AFTER DELETE ON "database_values"
    REFERENCING OLD TABLE AS old_parts FOR EACH STATEMENT EXECUTE FUNCTION planno_card_parts_touched();
CREATE TRIGGER "checklist_items_inserted" AFTER INSERT ON "checklist_items"
    REFERENCING NEW TABLE AS new_parts FOR EACH STATEMENT EXECUTE FUNCTION planno_card_parts_touched();
CREATE TRIGGER "checklist_items_updated" AFTER UPDATE ON "checklist_items"
    REFERENCING NEW TABLE AS new_parts FOR EACH STATEMENT EXECUTE FUNCTION planno_card_parts_touched();
CREATE TRIGGER "checklist_items_deleted" AFTER DELETE ON "checklist_items"
    REFERENCING OLD TABLE AS old_parts FOR EACH STATEMENT EXECUTE FUNCTION planno_card_parts_touched();
