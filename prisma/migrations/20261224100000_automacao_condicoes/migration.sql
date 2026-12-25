-- Condições das automações ("só se"). As regras que já existem continuam agindo sempre.
ALTER TABLE "board_automations" ADD COLUMN "conditions" JSONB NOT NULL DEFAULT '[]';
