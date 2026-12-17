import { createHash } from "node:crypto";
import { appUrl } from "@/lib/app-url";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";

const HOUR = 60 * 60 * 1000;
/** Avisos por hora somando todos os erros: num dia ruim, dez e-mails já contam a história. */
export const MAX_ALERTS_PER_HOUR = 10;
const FORGET_AFTER = 30 * 24 * HOUR;
/** Quem está esperando a página não espera o banco ou o e-mail mais do que isto. */
const DB_TIMEOUT = 3_000;
const MAIL_TIMEOUT = 8_000;

/** Pedido cancelado por quem acessa, como ao fechar a aba: não é defeito. */
const IGNORED = new Set(["AbortError", "ResponseAborted"]);

export interface ErrorPlace {
    /** Rota do app, como "/paginas/[pageId]", ou uma descrição do que estava rodando. */
    where: string;
    method?: string;
    /** Endereço acessado. Só aparece no e-mail quando não contém um código secreto. */
    path?: string;
    browser?: string;
    /** O erro aconteceu na tela da pessoa, e não no servidor. */
    inBrowser?: boolean;
}

/**
 * Endereço para o e-mail, sem o que vem depois do "?". Links públicos, convites e redefinições de
 * senha levam um código que dá acesso, então só os endereços desta lista aparecem.
 */
function safePath(path?: string) {
    const clean = path?.split(/[?#]/)[0];
    return clean && /^\/(paginas|calendario|tarefas|inicio|configuracoes|perfil|favoritos|lixeira|paginas-workspace|imprimir|api\/(databases|pages|calendar))(\/|$)/.test(clean) ? clean : null;
}

/** Tira senhas de endereços como "postgres://usuario:senha@servidor". */
const hideSecrets = (text: string) => text.replace(/(\w+:\/\/)[^\s/@]+@/g, "$1…@");

function describe(error: unknown) {
    const e = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Erro sem descrição");
    const digest = typeof error === "object" && error !== null && "digest" in error ? String(error.digest).slice(0, 100) : null;
    return { name: e.name, message: hideSecrets(e.message).trim().slice(0, 1500), stack: hideSecrets(e.stack ?? "").slice(0, 4000), digest };
}

/** O mesmo erro no mesmo lugar tem a mesma chave, mesmo se a mensagem cita ids ou números diferentes. */
function alertKey(name: string, message: string, where: string) {
    const pattern = message.replace(/[a-z0-9_-]*\d[a-z0-9_-]*/gi, "#");
    return createHash("sha256").update(`${where}\n${name}\n${pattern}`).digest("hex");
}

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Tempo esgotado")), ms); });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Conta o erro e decide se sai um e-mail: um por hora para o mesmo erro, e no máximo
 * MAX_ALERTS_PER_HOUR no total. Devolve quantas vezes ele aconteceu sem aviso, ou null para não avisar.
 */
async function claim(key: string, now: Date): Promise<number | null> {
    const hourAgo = new Date(now.getTime() - HOUR);
    return prisma.$transaction(async (tx) => {
        await tx.errorAlert.createMany({ data: [{ key }], skipDuplicates: true });
        // Trava a linha: com o mesmo erro em vários acessos ao mesmo tempo, só um manda o e-mail.
        await tx.$queryRaw`SELECT key FROM error_alerts WHERE key = ${key} FOR UPDATE`;
        const alert = await tx.errorAlert.findUniqueOrThrow({ where: { key } });
        const recent = alert.lastSentAt !== null && alert.lastSentAt > hourAgo;
        if (recent || (await tx.errorAlert.count({ where: { lastSentAt: { gt: hourAgo } } })) >= MAX_ALERTS_PER_HOUR) {
            await tx.errorAlert.update({ where: { key }, data: { missed: { increment: 1 }, lastSeenAt: now } });
            return null;
        }
        await tx.errorAlert.update({ where: { key }, data: { missed: 0, lastSentAt: now, lastSeenAt: now } });
        await tx.errorAlert.deleteMany({ where: { lastSeenAt: { lt: new Date(now.getTime() - FORGET_AFTER) } } });
        return alert.missed;
    });
}

const memory = globalThis as unknown as { lastAlertWithoutDb?: number };

/** Com o banco fora do ar, toda página falha de um jeito: sai um aviso por hora, contado na memória. */
function claimWithoutDb(now: Date) {
    if (now.getTime() - (memory.lastAlertWithoutDb ?? 0) < HOUR) return null;
    memory.lastAlertWithoutDb = now.getTime();
    return 0;
}

/**
 * Avisa por e-mail, no endereço de ERROR_EMAIL, que algo quebrou. Sem ERROR_EMAIL, não faz nada.
 * Nunca lança erro: uma falha no aviso só vai para o log.
 */
export async function reportError(error: unknown, place: ErrorPlace, now = new Date()) {
    const to = process.env.ERROR_EMAIL?.trim();
    if (!to || (error instanceof Error && IGNORED.has(error.name))) return;
    try {
        const { name, message, stack, digest } = describe(error);
        let dbDown = false;
        const missed = await within(claim(alertKey(name, message, place.where), now), DB_TIMEOUT).catch(() => {
            dbDown = true;
            return claimWithoutDb(now);
        });
        if (missed === null) return;

        const path = safePath(place.path);
        // A mensagem do Prisma começa por qual consulta falhou; o motivo vem nas linhas seguintes.
        const summary = message.split("\n").find((line) => line.trim() && !/^Invalid `.*` invocation/.test(line))?.trim() || name;
        const lines = [
            place.inBrowser ? "Uma tela do Planno quebrou no navegador de alguém." : "Algo quebrou no servidor do Planno.",
            dbDown && "O banco de dados também não respondeu: ele pode ser a causa.",
            "",
            `Erro: ${name}: ${message}`,
            `Onde: ${[place.method, place.where].filter(Boolean).join(" ")}`,
            path && path !== place.where && `Endereço: ${path}`,
            digest && `Código mostrado na tela: ${digest}`,
            `Quando: ${now.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} (horário de Brasília)`,
            place.browser && `Navegador: ${place.browser.slice(0, 300)}`,
            missed > 0 && `Desde o último aviso, este erro aconteceu mais ${missed === 1 ? "1 vez" : `${missed} vezes`}.`,
            "",
            "Detalhes técnicos:",
            stack || "(sem detalhes)",
            "",
            `O mesmo erro não gera outro e-mail por 1 hora. App: ${appUrl()}`,
        ];
        await within(
            sendMail({
                to,
                subject: `[Planno] Erro: ${summary.replace(/\s+/g, " ").slice(0, 120)}`,
                text: lines.filter((line) => typeof line === "string").join("\n"),
            }),
            MAIL_TIMEOUT
        );
    } catch (e) {
        console.error("Não foi possível avisar do erro por e-mail:", e);
    }
}
