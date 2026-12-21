import { runCron } from "@/lib/cron";
import { reportError } from "@/lib/error-alerts";
import { sendDigests } from "@/lib/weekly-digest";

// O limite da Vercel. Com muita gente, o envio continua em outras rodadas (veja `runCron`).
export const maxDuration = 60;

/**
 * Disparado todo dia às 8h de Brasília (vercel.json, ou o serviço cron do Docker). Só mandam e-mail
 * os workspaces cujo proprietário escolheu o dia de hoje.
 */
export function GET(req: Request) {
    return runCron(req, "o resumo semanal não foi enviado", async (after) => {
        const { next, ...result } = await sendDigests({ after });
        console.log("Resumo semanal:", result);
        if (result.failed > 0)
            await reportError(new Error("Alguns resumos semanais não foram enviados. O motivo de cada um está no log do servidor."), { where: "enviar o resumo semanal" });
        return { result, next };
    });
}
