import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string }> };

async function getMember(dbId: string, userId: string) {
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        include: {
            page: { include: { workspace: { include: { members: { where: { userId } } } } } },
            properties: { orderBy: { order: "asc" } },
            views: { orderBy: { order: "asc" } },
            rows: {
                orderBy: { order: "asc" },
                include: { values: true },
            },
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

    return Response.json(db);
}
