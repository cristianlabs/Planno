import { auth } from "@/lib/auth";
import { HISTORY_LIMIT } from "@/lib/card-history";
import { checklistAccess } from "@/lib/checklist";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string; rowId: string }> };

/** O que aconteceu com o card, do mais recente ao mais antigo. Convidados também veem. */
export async function GET(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId, rowId } = await params;
    if (!(await checklistAccess(dbId, rowId, session.user.id))) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const activities = await prisma.cardActivity.findMany({
        where: { rowId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: HISTORY_LIMIT,
        select: {
            id: true,
            type: true,
            data: true,
            createdAt: true,
            actor: { select: { id: true, name: true } },
        },
    });
    return Response.json(activities);
}
