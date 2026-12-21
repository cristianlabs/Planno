import { auth } from "@/lib/auth";
import { boardReport } from "@/lib/board-report";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string }> };

/** Relatório do quadro. Quem vê o quadro, convidado inclusive, vê o relatório. */
export async function GET(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId } = await params;
    const member = await prisma.workspaceMember.findFirst({
        where: { userId: session.user.id, workspace: { pages: { some: { database: { id: dbId } } } } },
        select: { id: true },
    });
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });

    return Response.json(await boardReport(dbId));
}
