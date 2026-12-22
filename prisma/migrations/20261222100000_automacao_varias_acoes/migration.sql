-- Uma regra de automação passa a ter várias ações: a ação que havia vira a única da lista.
ALTER TABLE "board_automations" RENAME COLUMN "action" TO "actions";
UPDATE "board_automations" SET "actions" = jsonb_build_array("actions") WHERE jsonb_typeof("actions") = 'object';
