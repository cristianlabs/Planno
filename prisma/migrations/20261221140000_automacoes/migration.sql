-- Automações do quadro: regras "quando isto acontecer com um card, faça aquilo".
CREATE TABLE "board_automations" (
    "id" TEXT NOT NULL,
    "database_id" TEXT NOT NULL,
    "trigger" JSONB NOT NULL,
    "action" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "board_automations_pkey" PRIMARY KEY ("id")
);

-- Regras de prazo vencido que já agiram em cada card, para não agir duas vezes no mesmo prazo.
CREATE TABLE "automation_runs" (
    "automation_id" TEXT NOT NULL,
    "row_id" TEXT NOT NULL,
    "due" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_runs_pkey" PRIMARY KEY ("automation_id","row_id","due")
);

CREATE INDEX "board_automations_database_id_idx" ON "board_automations"("database_id");
CREATE INDEX "automation_runs_row_id_idx" ON "automation_runs"("row_id");

ALTER TABLE "board_automations" ADD CONSTRAINT "board_automations_database_id_fkey" FOREIGN KEY ("database_id") REFERENCES "databases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_automation_id_fkey" FOREIGN KEY ("automation_id") REFERENCES "board_automations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_row_id_fkey" FOREIGN KEY ("row_id") REFERENCES "database_rows"("id") ON DELETE CASCADE ON UPDATE CASCADE;
