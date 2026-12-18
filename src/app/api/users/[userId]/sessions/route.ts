import { auth } from "@/lib/auth";
import { countOtherSessions, endOtherSessions } from "@/lib/sessions";

type Ctx = { params: Promise<{ userId: string }> };

async function current(params: Ctx["params"]) {
    const session = await auth();
    if (!session?.user?.id || !session.sessionId) return { error: Response.json({ error: "Não autorizado" }, { status: 401 }) };
    const { userId } = await params;
    if (userId !== session.user.id) return { error: Response.json({ error: "Proibido" }, { status: 403 }) };
    return { userId, sessionId: session.sessionId };
}

/** Em quantos outros aparelhos a pessoa está conectada. */
export async function GET(_req: Request, { params }: Ctx) {
    const { userId, sessionId, error } = await current(params);
    if (error) return error;
    return Response.json({ others: await countOtherSessions(userId, sessionId) });
}

/** Desconecta todos os outros aparelhos. Este continua conectado. */
export async function DELETE(_req: Request, { params }: Ctx) {
    const { userId, sessionId, error } = await current(params);
    if (error) return error;
    return Response.json({ ended: await endOtherSessions(userId, sessionId) });
}
