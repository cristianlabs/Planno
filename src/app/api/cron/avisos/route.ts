import { refuseCron } from "@/lib/cron";
import { createDueReminders } from "@/lib/due-reminders";
import { reportError } from "@/lib/error-alerts";
import { createEventReminders } from "@/lib/event-reminders";
import { prisma } from "@/lib/prisma";
import { sendPush } from "@/lib/push";

export const maxDuration = 60;

/** Antes disto, em Brasília, ninguém recebe aviso de prazo nem de evento de dia inteiro: eles "começam" à meia-noite. */
const MORNING = 8;

/**
 * Cria os avisos de prazo e os lembretes de evento de quem ligou as notificações em algum aparelho,
 * e os envia. Sem isto, eles só seriam criados quando a pessoa abrisse o app. Pode ser chamado a
 * qualquer intervalo: cada aviso sai uma vez só. Quanto mais frequente, mais pontual o lembrete.
 */
export async function GET(req: Request) {
    const refused = refuseCron(req, "os avisos do celular não foram enviados");
    if (refused) return refused;

    const now = new Date();
    const hour = Number(now.toLocaleTimeString("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit" }).slice(0, 2));
    const morning = hour >= MORNING;
    const users = await prisma.user.findMany({ where: { pushSubscriptions: { some: {} } }, select: { id: true } });

    const result = { people: users.length, created: 0, failed: 0 };
    for (const { id } of users) {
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
    }
    return Response.json(result);
}
