-- O sino deixa de recalcular os avisos de prazo e os lembretes de evento a cada consulta: guarda
-- quando precisa fazer isso de novo.
ALTER TABLE "users" ADD COLUMN "reminders_check_at" TIMESTAMP(3);
