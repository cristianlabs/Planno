import { timingSafeEqual } from "node:crypto";
import { sendWeeklyDigests } from "@/lib/weekly-digest";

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

/** Disparado toda segunda às 8h de Brasília (vercel.json, ou o serviço cron do Docker). */
export async function GET(req: Request) {
    if (!process.env.CRON_SECRET) {
        console.error("CRON_SECRET não está configurado: o resumo semanal não foi enviado.");
        return Response.json({ error: "Não configurado" }, { status: 503 });
    }
    if (!authorized(req)) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const result = await sendWeeklyDigests();
    console.log("Resumo semanal:", result);
    return Response.json(result);
}
