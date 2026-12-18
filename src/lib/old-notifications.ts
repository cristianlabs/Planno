import { prisma } from "@/lib/prisma";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Avisos lidos ficam este tempo no sino. */
export const KEEP_READ_DAYS = 30;
/** Avisos não lidos ficam mais, para quem passou um tempo fora. */
export const KEEP_UNREAD_DAYS = 90;

/**
 * Apaga os avisos antigos, para a tabela não crescer para sempre; o sino só mostra os 30 mais recentes.
 * Os avisos de prazo e de evento não voltam: eles só são criados até 7 dias depois do prazo e até o
 * fim do evento. Devolve quantos apagou.
 */
export async function deleteOldNotifications(now = new Date()) {
    const { count } = await prisma.notification.deleteMany({
        where: {
            OR: [
                { read: true, createdAt: { lt: new Date(now.getTime() - KEEP_READ_DAYS * DAY_MS) } },
                { createdAt: { lt: new Date(now.getTime() - KEEP_UNREAD_DAYS * DAY_MS) } },
            ],
        },
    });
    return count;
}
