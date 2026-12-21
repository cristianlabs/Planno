import { createDueReminders } from "@/lib/due-reminders";
import { checkEventReminders, REMINDERS_EVERY_MS } from "@/lib/event-reminders";
import { prisma } from "@/lib/prisma";

/** Se o recálculo falhar, o sino tenta de novo depois disto, e não a cada consulta. */
const RETRY_MS = 60_000;

type Created = Awaited<ReturnType<typeof createDueReminders>>;

/**
 * Cria os avisos de prazo e os lembretes de evento da pessoa, mas não a cada consulta do sino: no
 * máximo a cada `REMINDERS_EVERY_MS`, ou antes, na hora em que vence o próximo lembrete de evento.
 * Os prazos são por dia, então alguns minutos de atraso não mudam nada; os lembretes chegam no minuto.
 * Mudar um evento faz os membros do workspace recalcularem na consulta seguinte (`recheckReminders`).
 *
 * Duas abas consultando juntas: só uma recalcula. Devolve os avisos novos de cada tipo, ou o erro de
 * cada um, que fica para quem chamou registrar; com erro, tenta de novo em `RETRY_MS`.
 */
export async function remindersFor(userId: string, now = new Date()) {
    // Reserva o recálculo: a condição e a gravação são uma só operação no banco.
    const claimed = await prisma.user.updateMany({
        where: { id: userId, OR: [{ remindersCheckAt: null }, { remindersCheckAt: { lte: now } }] },
        data: { remindersCheckAt: new Date(now.getTime() + RETRY_MS) },
    });
    if (claimed.count === 0) return null;

    const [due, events] = await Promise.allSettled([createDueReminders(userId), checkEventReminders(userId, now)]);
    if (due.status === "fulfilled" && events.status === "fulfilled") {
        const later = now.getTime() + REMINDERS_EVERY_MS;
        const next = events.value.nextAt && events.value.nextAt.getTime() < later ? events.value.nextAt : new Date(later);
        await prisma.user.update({ where: { id: userId }, data: { remindersCheckAt: next } });
    }
    return {
        due: due.status === "fulfilled" ? due.value : ({ error: due.reason } as { error: unknown }),
        events: events.status === "fulfilled" ? events.value.created : ({ error: events.reason } as { error: unknown }),
    } satisfies Record<string, Created | { error: unknown }>;
}

/** Um evento com lembrete mudou: quem pode recebê-lo recalcula na próxima consulta do sino. */
export function recheckReminders(workspaceId: string) {
    return prisma.user.updateMany({
        where: { workspaces: { some: { workspaceId } }, remindersCheckAt: { not: null } },
        data: { remindersCheckAt: null },
    });
}
