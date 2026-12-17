import { timingSafeEqual } from "node:crypto";
import { reportError } from "@/lib/error-alerts";
import { sendDigests } from "@/lib/weekly-digest";

// Tempo para mandar os e-mails de todo mundo, um de cada vez.
export const maxDuration = 60;

/** Só o agendador entra: a Vercel manda "Authorization: Bearer <CRON_SECRET>" sozinha. */
function authorized(req: Request) {
    const secret = process.env.CRON_SECRET;
    if (!secret) return false;
    const given = Buffer.from(req.headers.get("authorization") ?? "");
    const expected = Buffer.from(`Bearer ${secret}`);
    return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Disparado todo dia às 8h de Brasília (vercel.json, ou o serviço cron do Docker). Só mandam e-mail
 * os workspaces cujo proprietário escolheu o dia de hoje.
 */
export async function GET(req: Request) {
    if (!process.env.CRON_SECRET) {
        console.error("CRON_SECRET não está configurado: o resumo semanal não foi enviado.");
        return Response.json({ error: "Não configurado" }, { status: 503 });
    }
    if (!authorized(req)) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const result = await sendDigests();
    console.log("Resumo semanal:", result);
    if (result.failed > 0)
        await reportError(new Error("Alguns resumos semanais não foram enviados. O motivo de cada um está no log do servidor."), { where: "enviar o resumo semanal" });
    return Response.json(result);
}
