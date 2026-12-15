-- Lembrete de evento no sino: quantos minutos antes, e se vai para todo o workspace.
ALTER TABLE "calendar_events" ADD COLUMN "remind_minutes" INTEGER;
ALTER TABLE "calendar_events" ADD COLUMN "remind_everyone" BOOLEAN NOT NULL DEFAULT false;
