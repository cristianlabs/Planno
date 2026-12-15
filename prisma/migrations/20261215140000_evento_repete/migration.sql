-- Eventos que se repetem: a regra, até quando, e os dias excluídos um a um.
ALTER TABLE "calendar_events" ADD COLUMN "repeat" TEXT;
ALTER TABLE "calendar_events" ADD COLUMN "repeat_until" TIMESTAMP(3);
ALTER TABLE "calendar_events" ADD COLUMN "skip_dates" TIMESTAMP(3)[] DEFAULT ARRAY[]::TIMESTAMP(3)[];

-- A tela busca, além dos eventos do mês, os que se repetem e começaram antes dele.
CREATE INDEX "calendar_events_workspace_id_repeat_idx" ON "calendar_events"("workspace_id", "repeat");
