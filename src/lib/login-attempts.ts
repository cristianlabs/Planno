import { prisma } from "@/lib/prisma";

const WINDOW_MS = 15 * 60 * 1000;
/** Erros de senha seguidos de um mesmo lugar para uma mesma conta. */
const MAX_PER_ACCOUNT = 10;
/** Erros de um mesmo lugar somando todas as contas, para quem testa muitos e-mails. Quem acerta não conta. */
const MAX_PER_ADDRESS = 50;

/**
 * Endereço de quem fez o pedido. Na Vercel e atrás do Caddy, o primeiro item do
 * x-forwarded-for é preenchido pelo próprio servidor, e não por quem acessa.
 */
export function clientAddress(headers: Headers) {
    return headers.get("x-forwarded-for")?.split(",")[0].trim() || headers.get("x-real-ip") || "desconhecido";
}

/** Códigos errados do login em duas etapas, somando todos os lugares. */
const MAX_CODES = 10;

const accountKey = (email: string, address: string) => `${email}|${address}`;
const addressKey = (address: string) => `endereco|${address}`;

const codeKey = (userId: string) => `codigo|${userId}`;

const forgetExpired = () => prisma.loginAttempt.deleteMany({ where: { expiresAt: { lt: new Date() } } });
const count = (key: string, windowMs = WINDOW_MS) =>
    prisma.loginAttempt.upsert({
        where: { key },
        create: { key, count: 1, expiresAt: new Date(Date.now() + windowMs) },
        update: { count: { increment: 1 } },
    });

/**
 * Conta uma tentativa de senha e devolve se ela pode continuar. Chame antes de conferir a senha,
 * para pedidos simultâneos não passarem do limite. Vale também para e-mails sem conta, para o
 * bloqueio não revelar quem tem cadastro. O limite é por conta e por lugar: errar a senha de
 * alguém de propósito não impede essa pessoa de entrar de onde ela está.
 */
export async function allowAttempt(email: string, address: string) {
    const [, account, all] = await prisma.$transaction([
        forgetExpired(),
        count(accountKey(email, address)),
        count(addressKey(address)),
    ]);
    return account.count <= MAX_PER_ACCOUNT && all.count <= MAX_PER_ADDRESS;
}

/**
 * Depois de acertar a senha. Os erros da conta são esquecidos. No limite do lugar, só esta tentativa
 * deixa de contar: num escritório com uma internet só, quem entra certo não ocupa a vez dos outros.
 * Os erros de antes continuam contando, para quem tenta muitos e-mails não zerar o limite entrando
 * com uma conta própria.
 */
export async function clearAttempts(email: string, address: string) {
    await prisma.$transaction([
        prisma.loginAttempt.deleteMany({ where: { key: accountKey(email, address) } }),
        prisma.loginAttempt.updateMany({ where: { key: addressKey(address), count: { gt: 0 } }, data: { count: { decrement: 1 } } }),
    ]);
}

/**
 * Conta uma tentativa de código e devolve se ela pode continuar. Só chega aqui quem já acertou a
 * senha, então o limite vale para a conta toda: um código tem 6 números, e quem roubou a senha
 * poderia testar muitos a partir de vários lugares.
 */
export async function allowCode(userId: string) {
    const [, codes] = await prisma.$transaction([forgetExpired(), count(codeKey(userId))]);
    return codes.count <= MAX_CODES;
}

export async function clearCodes(userId: string) {
    await prisma.loginAttempt.deleteMany({ where: { key: codeKey(userId) } });
}

/**
 * Conta uma ação que manda e-mail, como um convite, e devolve se ela pode continuar. Cada chave tem
 * até `max` dentro de `windowMs`, contados a partir da primeira.
 */
export async function allowAction(key: string, max: number, windowMs: number) {
    const [, action] = await prisma.$transaction([forgetExpired(), count(key, windowMs)]);
    return action.count <= max;
}
