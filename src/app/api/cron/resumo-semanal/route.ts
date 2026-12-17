import { refuseCron } from "@/lib/cron";
import { reportError } from "@/lib/error-alerts";
import { sendDigests } from "@/lib/weekly-digest";

// Tempo para mandar os e-mails de todo mundo, um de cada vez.
export const maxDuration = 60;

/**
 * Disparado todo dia às 8h de Brasília (vercel.json, ou o serviço cron do Docker). Só mandam e-mail
 * os workspaces cujo proprietário escolheu o dia de hoje.
 */
export async function GET(req: Request) {
    const refused = refuseCron(req, "o resumo semanal não foi enviado");
    if (refused) return refused;

    const result = await sendDigests();
    console.log("Resumo semanal:", result);
    if (result.failed > 0)
        await reportError(new Error("Alguns resumos semanais não foram enviados. O motivo de cada um está no log do servidor."), { where: "enviar o resumo semanal" });
    return Response.json(result);
}
