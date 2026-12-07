import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { databaseContent } from "@/lib/database-query";

type Ctx = { params: Promise<{ dbId: string }> };

async function getMember(dbId: string, userId: string) {
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        select: {
            id: true,
            pageId: true,
            page: { select: { workspace: { select: { members: { where: { userId }, select: { role: true } } } } } },
            ...databaseContent,
        },
    });
    return { db, member: db?.page.workspace.members[0] ?? null };
}

export async function GET(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId } = await params;
    const { db, member } = await getMember(dbId, session.user.id);
    if (!db || !member) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const { page: _page, ...data } = db;
    return Response.json(data);
}
