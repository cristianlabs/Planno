-- Avisos do sino apagados junto com o card, o comentário ou o evento de que falam. Sem estes índices,
-- cada remoção lia a tabela inteira. A expressão é a mesma que o Prisma gera para `data: { path: [...] }`.
CREATE INDEX "notifications_row_id_idx" ON "notifications" (("data" #> '{rowId}'));
CREATE INDEX "notifications_comment_id_idx" ON "notifications" (("data" #> '{commentId}'));
CREATE INDEX "notifications_event_id_idx" ON "notifications" (("data" #> '{eventId}'));
