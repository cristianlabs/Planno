import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { pushKeys } from "@/lib/push-service";
import { deviceSchema, subscribeSchema } from "@/lib/validations/push";

/** Aparelhos por pessoa. Ao passar disto, o que está sem uso há mais tempo sai. */
const MAX_DEVICES = 10;

const UNAUTHORIZED = () => Response.json({ error: "Não autorizado" }, { status: 401 });

/** A chave que o navegador precisa para se inscrever. */
export async function GET() {
    const session = await auth();
    if (!session?.user?.id) return UNAUTHORIZED();
    return Response.json({ publicKey: pushKeys().publicKey });
}

/**
 * Liga as notificações deste aparelho para quem está nele, ou confirma que continuam ligadas. Se
 * eram de outra pessoa que usou o mesmo aparelho, passam para esta.
 */
export async function POST(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return UNAUTHORIZED();
    const userId = session.user.id;

    const body = await readBody(req, subscribeSchema);
    if (body.error) return body.error;
    const { endpoint, keys, replaces } = body.data;

    if (replaces && replaces !== endpoint) await prisma.pushSubscription.deleteMany({ where: { endpoint: replaces, userId } });
    // Ligadas à sessão deste aparelho: quando ela acaba, as notificações param de chegar aqui.
    const data = { userId, sessionId: session.sessionId ?? null, p256dh: keys.p256dh, auth: keys.auth, updatedAt: new Date() };
    await prisma.pushSubscription.upsert({ where: { endpoint }, create: { endpoint, ...data }, update: data });

    const extra = await prisma.pushSubscription.findMany({ where: { userId }, orderBy: { updatedAt: "desc" }, skip: MAX_DEVICES, select: { id: true } });
    if (extra.length > 0) await prisma.pushSubscription.deleteMany({ where: { id: { in: extra.map((s) => s.id) } } });
    return Response.json({ ok: true }, { status: 201 });
}

/** Desliga as notificações deste aparelho. */
export async function DELETE(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return UNAUTHORIZED();

    const body = await readBody(req, deviceSchema);
    if (body.error) return body.error;
    await prisma.pushSubscription.deleteMany({ where: { endpoint: body.data.endpoint, userId: session.user.id } });
    return Response.json({ ok: true });
}
