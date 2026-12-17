import { timingSafeEqual } from "node:crypto";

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
