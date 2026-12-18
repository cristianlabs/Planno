import { localDate } from "@/lib/cards";
import { prisma } from "@/lib/prisma";
import { openTasks } from "@/lib/tasks";

/** Cards atrasados há mais tempo que isto não geram aviso: eles já aparecem em Minhas tarefas. */
const OVERDUE_DAYS = 7;

/**
 * Cria no sino o aviso dos cards da pessoa que vencem hoje ou amanhã, ou que venceram nesta semana.
 * Roda quando o sino consulta, e não num horário fixo, então funciona sem agendador de tarefas.
 * Cada card avisa uma vez por data de prazo: se o prazo mudar, vem um aviso novo.
 * Quem ligou as notificações no celular recebe também pelo agendador. Devolve só os avisos novos.
 */
export async function createDueReminders(userId: string) {
    const from = localDate(-OVERDUE_DAYS);
    const until = localDate(1);
    // O banco já filtra o prazo: o sino pergunta a cada minuto, e a pessoa pode ter milhares de cards.
    const due = await openTasks(userId, undefined, { from, to: until });
    if (due.length === 0) return [];

    return prisma.notification.createManyAndReturn({
        data: due.map((task) => ({
            userId,
            type: "DUE",
            // A chave única impede o aviso repetido, mesmo com duas abas consultando ao mesmo tempo.
            key: `due:${userId}:${task.id}:${task.due}`,
            data: { pageId: task.page.id, rowId: task.id, pageTitle: task.page.title, body: task.title, due: task.due },
        })),
        skipDuplicates: true,
    });
}
