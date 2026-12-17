import { prisma } from "@/lib/prisma";
import { occurrences } from "@/lib/recurrence";

/** O maior lembrete oferecido na tela: uma semana antes. */
export const MAX_REMIND_MINUTES = 7 * 24 * 60;

/** Evento sem horário de fim conta como de uma hora, para o lembrete não sumir logo que começa. */
const DEFAULT_DURATION_MS = 60 * 60_000;

/**
 * Cria no sino o lembrete dos eventos que começam em breve, pelo que cada evento pediu: para quem
 * o criou, ou para todo o workspace. Roda quando o sino consulta, como os avisos de prazo.
 * Cada evento avisa uma vez por horário de início; se o horário mudar, vem um lembrete novo.
 * Quem abre o app depois de o evento terminar não recebe mais o lembrete.
 * Com `allDay: false`, os eventos de dia inteiro ficam para a próxima vez. Devolve só os lembretes novos.
 */
export async function createEventReminders(userId: string, now = new Date(), { allDay = true } = {}) {
    const windowStart = new Date(now.getTime() - 24 * 60 * 60_000);
    const windowEnd = new Date(now.getTime() + MAX_REMIND_MINUTES * 60_000);
    const events = await prisma.calendarEvent.findMany({
        where: {
            remindMinutes: { not: null },
            ...(!allDay && { allDay: false }),
            workspace: { members: { some: { userId } } },
            AND: [
                { OR: [{ createdById: userId }, { remindEveryone: true }] },
                // Os que começam em breve, e os que se repetem desde antes e ainda não acabaram.
                {
                    OR: [
                        { startAt: { gte: windowStart, lte: windowEnd } },
                        { repeat: { not: null }, startAt: { lte: windowEnd }, OR: [{ repeatUntil: null }, { repeatUntil: { gte: windowStart } }] },
                    ],
                },
            ],
        },
        include: { page: { select: { id: true, title: true, deleted: true } } },
    });

    // Cada vez que o evento acontece na janela conta como um lembrete à parte.
    const due = events.flatMap((e) =>
        occurrences(e, windowStart, windowEnd)
            .filter((o) => {
                const remindAt = o.startAt.getTime() - e.remindMinutes! * 60_000;
                const endsAt = o.endAt?.getTime() ?? o.startAt.getTime() + DEFAULT_DURATION_MS;
                return remindAt <= now.getTime() && now.getTime() < endsAt;
            })
            .map((o) => ({ ...e, startAt: o.startAt }))
    );
    if (due.length === 0) return [];

    return prisma.notification.createManyAndReturn({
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

/**
 * Lembretes já enviados de um evento que mudou de horário ou foi excluído deixam de valer. Com
 * `startAt`, só os daquela repetição.
 */
export function clearEventReminders(eventId: string, startAt?: Date) {
    return prisma.notification.deleteMany({
        where: {
            type: "EVENT",
            AND: [
                { data: { path: ["eventId"], equals: eventId } },
                ...(startAt ? [{ data: { path: ["startAt"], equals: startAt.toISOString() } }] : []),
            ],
        },
    });
}
