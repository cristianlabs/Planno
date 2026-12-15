import { prisma } from "@/lib/prisma";

/** O maior lembrete oferecido na tela: uma semana antes. */
export const MAX_REMIND_MINUTES = 7 * 24 * 60;

/** Evento sem horário de fim conta como de uma hora, para o lembrete não sumir logo que começa. */
const DEFAULT_DURATION_MS = 60 * 60_000;

/**
 * Cria no sino o lembrete dos eventos que começam em breve, pelo que cada evento pediu: para quem
 * o criou, ou para todo o workspace. Roda quando o sino consulta, como os avisos de prazo.
 * Cada evento avisa uma vez por horário de início; se o horário mudar, vem um lembrete novo.
 * Quem abre o app depois de o evento terminar não recebe mais o lembrete.
 */
export async function createEventReminders(userId: string, now = new Date()) {
    const events = await prisma.calendarEvent.findMany({
        where: {
            remindMinutes: { not: null },
            workspace: { members: { some: { userId } } },
            OR: [{ createdById: userId }, { remindEveryone: true }],
            startAt: { gte: new Date(now.getTime() - 24 * 60 * 60_000), lte: new Date(now.getTime() + MAX_REMIND_MINUTES * 60_000) },
        },
        include: { page: { select: { id: true, title: true, deleted: true } } },
    });

    const due = events.filter((e) => {
        const remindAt = e.startAt.getTime() - e.remindMinutes! * 60_000;
        const endsAt = e.endAt?.getTime() ?? e.startAt.getTime() + DEFAULT_DURATION_MS;
        return remindAt <= now.getTime() && now.getTime() < endsAt;
    });
    if (due.length === 0) return;

    await prisma.notification.createMany({
        data: due.map((e) => {
            const page = e.page && !e.page.deleted ? e.page : null;
            return {
                userId,
                type: "EVENT",
                // A chave única impede o lembrete repetido, mesmo com duas abas consultando ao mesmo tempo.
                key: `event:${userId}:${e.id}:${e.startAt.toISOString()}`,
                data: {
                    eventId: e.id,
                    body: e.title,
                    startAt: e.startAt.toISOString(),
                    allDay: e.allDay,
                    ...(page && { pageId: page.id, pageTitle: page.title }),
                },
            };
        }),
        skipDuplicates: true,
    });
}

/** Lembretes já enviados de um evento que mudou de horário ou foi excluído deixam de valer. */
export function clearEventReminders(eventId: string) {
    return prisma.notification.deleteMany({ where: { type: "EVENT", data: { path: ["eventId"], equals: eventId } } });
}
