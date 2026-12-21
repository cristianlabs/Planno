import { inBatches, runCron } from "@/lib/cron";
import { createDueReminders } from "@/lib/due-reminders";
import { reportError } from "@/lib/error-alerts";
import { createEventReminders } from "@/lib/event-reminders";
import { prisma } from "@/lib/prisma";
import { sendPush } from "@/lib/push";

export const maxDuration = 60;

/** Antes disto, em Brasília, ninguém recebe aviso de prazo nem de evento de dia inteiro: eles "começam" à meia-noite. */
const MORNING = 8;
/** Pessoas tratadas ao mesmo tempo: cada uma espera o banco e os serviços de notificação. */
const AT_ONCE = 10;

/**
 * Cria os avisos de prazo e os lembretes de evento de quem ligou as notificações em algum aparelho,
 * e os envia. Sem isto, eles só seriam criados quando a pessoa abrisse o app. Pode ser chamado a
 * qualquer intervalo: cada aviso sai uma vez só. Quanto mais frequente, mais pontual o lembrete.
 * Com muita gente, continua em outras rodadas (veja `runCron`).
 */
export function GET(req: Request) {
    return runCron(req, "os avisos do celular não foram enviados", async (after) => {
        const startedAt = performance.now();
        const now = new Date();
        const hour = Number(now.toLocaleTimeString("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit" }).slice(0, 2));
        const morning = hour >= MORNING;
        const users = await prisma.user.findMany({
            where: { pushSubscriptions: { some: {} }, ...(after && { id: { gt: after } }) },
            select: { id: true },
            orderBy: { id: "asc" },
        });

        const result = { people: 0, created: 0, failed: 0 };
        const next = await inBatches(users, AT_ONCE, async ({ id }) => {
            result.people++;
            try {
                const created = [
                    ...(morning ? await createDueReminders(id) : []),
                    ...(await createEventReminders(id, now, { allDay: morning })),
                ];
                await sendPush(created);
                result.created += created.length;
            } catch (e) {
                console.error(`Falha ao criar os avisos de ${id}:`, e);
                result.failed++;
                await reportError(e, { where: "criar os avisos do celular" });
            }
        }, startedAt);
        return { result, next };
    });
}
