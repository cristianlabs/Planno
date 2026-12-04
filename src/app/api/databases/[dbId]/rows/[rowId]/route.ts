import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string; rowId: string }> };

async function getMember(dbId: string, userId: string) {
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        include: { page: { include: { workspace: { include: { members: { where: { userId } } } } } } },
    });
    return db?.page.workspace.members[0] ?? null;
}

export async function DELETE(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId, rowId } = await params;
    const member = await getMember(dbId, session.user.id);
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    await prisma.databaseRow.delete({ where: { id: rowId } });
    return Response.json({ ok: true });
}
