import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

/** Sem uso por este tempo, a sessão acaba. É o mesmo prazo do cookie. */
export const SESSION_IDLE_MS = 30 * 24 * 60 * 60 * 1000;
/** O último uso é gravado no máximo uma vez a cada intervalo destes, para não escrever no banco a cada clique. */
const TOUCH_EVERY_MS = 60 * 60 * 1000;

/** Registra uma entrada nova. O id vai dentro do cookie, que é cifrado. */
export async function startSession(userId: string) {
    const id = randomBytes(24).toString("base64url");
    await prisma.session.create({ data: { id, userId } });
    return id;
}

/**
 * Confere a sessão a cada acesso. Devolve o nome e a cor do avatar atuais, ou null se a sessão
 * acabou: a pessoa saiu, trocou a senha, saiu dos outros aparelhos ou ficou 30 dias sem usar.
 */
export async function checkSession(sessionId: string, userId: string, now = new Date()) {
    const session = await prisma.session.findUnique({
        where: { id: sessionId },
        select: { userId: true, lastSeenAt: true, user: { select: { name: true, avatarColor: true } } },
    });
    if (!session || session.userId !== userId) return null;
    const idle = now.getTime() - session.lastSeenAt.getTime();
    if (idle > SESSION_IDLE_MS) return null;
    if (idle > TOUCH_EVERY_MS) await prisma.session.updateMany({ where: { id: sessionId }, data: { lastSeenAt: now } });
    return session.user;
}

export async function endSession(sessionId: string) {
    await prisma.session.deleteMany({ where: { id: sessionId } });
}

/** Encerra as outras sessões da pessoa e devolve quantas eram. Sem `keep`, encerra todas. */
export async function endOtherSessions(userId: string, keep?: string) {
    const { count } = await prisma.session.deleteMany({ where: { userId, ...(keep && { id: { not: keep } }) } });
    return count;
}

/** Quantos outros aparelhos estão com a sessão aberta. */
export async function countOtherSessions(userId: string, current: string, now = new Date()) {
    return prisma.session.count({
        where: { userId, id: { not: current }, lastSeenAt: { gt: new Date(now.getTime() - SESSION_IDLE_MS) } },
    });
}

/** Apaga o registro das sessões que já acabaram por falta de uso. */
export async function deleteIdleSessions(now = new Date()) {
    const { count } = await prisma.session.deleteMany({ where: { lastSeenAt: { lt: new Date(now.getTime() - SESSION_IDLE_MS) } } });
    return count;
}
