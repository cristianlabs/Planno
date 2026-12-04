import { prisma } from "@/lib/prisma";

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

/**
 * Conta uma tentativa de senha e devolve se ela pode continuar. Chame antes de conferir a senha,
 * para pedidos simultâneos não passarem do limite. Vale também para e-mails sem conta, para o
 * bloqueio não revelar quem tem cadastro.
 */
export async function allowAttempt(email: string) {
    const now = Date.now();
    await prisma.loginAttempt.deleteMany({ where: { expiresAt: { lt: new Date(now) } } });
    const { count } = await prisma.loginAttempt.upsert({
        where: { email },
        create: { email, count: 1, expiresAt: new Date(now + WINDOW_MS) },
        update: { count: { increment: 1 } },
    });
    return count <= MAX_ATTEMPTS;
}

export async function clearAttempts(email: string) {
    await prisma.loginAttempt.deleteMany({ where: { email } });
}
