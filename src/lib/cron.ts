import { timingSafeEqual } from "node:crypto";
import { after as nextAfter } from "next/server";
import { reportError } from "@/lib/error-alerts";

/**
 * Só o agendador entra: ele manda "Authorization: Bearer <CRON_SECRET>" (a Vercel faz isso sozinha).
 * Devolve a resposta de recusa, ou null se pode seguir.
 */
export function refuseCron(req: Request, what: string) {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
        console.error(`CRON_SECRET não está configurado: ${what}.`);
        return Response.json({ error: "Não configurado" }, { status: 503 });
    }
    const given = Buffer.from(req.headers.get("authorization") ?? "");
    const expected = Buffer.from(`Bearer ${secret}`);
    const ok = given.length === expected.length && timingSafeEqual(given, expected);
    return ok ? null : Response.json({ error: "Não autorizado" }, { status: 401 });
}

/**
 * Quanto uma rotina trabalha antes de passar o resto adiante. O limite da Vercel é 60 s
 * (`maxDuration`), e a pessoa que estiver no meio precisa de tempo para terminar.
 */
export const CRON_BUDGET_MS = 40_000;
/** Quantas vezes uma rotina passa o resto adiante no mesmo disparo, para nunca chamar a si mesma sem fim. */
const MAX_ROUNDS = 20;

/**
 * Faz `work` com cada item, `size` de cada vez, em ordem. Quando o tempo da rotina acaba, para entre
 * um lote e outro e devolve o id do último item feito, de onde a próxima rodada continua. Terminou
 * tudo: devolve null. `work` não deve lançar erro: cada item trata o seu.
 */
export async function inBatches<T extends { id: string }>(items: T[], size: number, work: (item: T) => Promise<void>, startedAt = performance.now()) {
    for (let i = 0; i < items.length; i += size) {
        if (i > 0 && performance.now() - startedAt > CRON_BUDGET_MS) return items[i - 1].id;
        await Promise.all(items.slice(i, i + size).map(work));
    }
    return null;
}

/**
 * Uma rotina que pode não caber no limite de tempo de um pedido. `run` faz o que der a partir do id
 * `after` (null: do começo) e devolve o resultado e o id de onde continuar, ou null se terminou.
 *
 * O disparo do agendador responde com o resultado da primeira rodada. Se sobrou trabalho, depois de
 * responder a rotina chama a si mesma, com o mesmo segredo, para continuar. Essas chamadas respondem
 * na hora (202) e trabalham depois, para quem chamou não ficar esperando.
 */
export async function runCron<R>(
    req: Request,
    what: string,
    run: (after: string | null) => Promise<{ result: R; next: string | null }>
) {
    const refused = refuseCron(req, what);
    if (refused) return refused;

    const url = new URL(req.url);
    const after = url.searchParams.get("depois");
    const round = Math.max(0, Number(url.searchParams.get("rodada")) || 0);

    async function chain(next: string) {
        if (round + 1 >= MAX_ROUNDS) {
            await reportError(new Error(`A rotina passou ${MAX_ROUNDS} vezes o resto adiante e parou: ${what}.`), { where: url.pathname });
            return;
        }
        const continueAt = new URL(url.pathname, url.origin);
        continueAt.searchParams.set("depois", next);
        continueAt.searchParams.set("rodada", String(round + 1));
        try {
            const res = await fetch(continueAt, { headers: { authorization: req.headers.get("authorization") ?? "" } });
            if (!res.ok) throw new Error(`Resposta ${res.status}`);
        } catch (e) {
            console.error(`Não foi possível continuar a rotina ${url.pathname}:`, e);
            await reportError(e, { where: `continuar a rotina ${url.pathname}` });
        }
    }

    if (round === 0) {
        const { result, next } = await run(after);
        if (next) nextAfter(() => chain(next));
        return Response.json({ ...result, continues: next !== null });
    }
    nextAfter(async () => {
        try {
            const { result, next } = await run(after);
            console.log(`${url.pathname}, rodada ${round + 1}:`, result);
            if (next) await chain(next);
        } catch (e) {
            console.error(`Falha na rotina ${url.pathname}:`, e);
            await reportError(e, { where: url.pathname });
        }
    });
    return Response.json({ continues: true }, { status: 202 });
}
