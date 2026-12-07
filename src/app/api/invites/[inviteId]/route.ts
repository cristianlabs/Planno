import { z } from "zod";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ inviteId: string }> };

const answerSchema = z.object({ action: z.enum(["accept", "decline"], { error: "Resposta inválida" }) });
const GONE = () => Response.json({ error: "Este convite expirou ou foi cancelado." }, { status: 404 });

/** A pessoa convidada aceita ou recusa. Só vale para a conta com o e-mail do convite. */
export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id || !session.user.email) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const body = await readBody(req, answerSchema);
    if (body.error) return body.error;

    const { inviteId } = await params;
    const invite = await prisma.invite.findFirst({
        where: { id: inviteId, email: session.user.email.toLowerCase(), expiresAt: { gt: new Date() } },
    });
    if (!invite) return GONE();

    const userId = session.user.id;
    const joined = await prisma.$transaction(async (tx) => {
        // Se outra aba já respondeu, não faz nada.
        const { count } = await tx.invite.deleteMany({ where: { id: invite.id } });
        if (count === 0 || body.data.action === "decline") return false;
        await tx.workspaceMember.upsert({
            where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId } },
            create: { workspaceId: invite.workspaceId, userId, role: invite.role },
            update: {},
        });
        return true;
    });

    return Response.json({ ok: true, workspaceId: joined ? invite.workspaceId : null });
}
