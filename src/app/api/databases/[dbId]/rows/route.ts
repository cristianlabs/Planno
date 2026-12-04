import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string }> };

export async function POST(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId } = await params;

    const db = await prisma.database.findUnique({
        where: { id: dbId },
        include: {
            page: { include: { workspace: { include: { members: { where: { userId: session.user.id } } } } } },
            rows: { orderBy: { order: "desc" }, take: 1 },
        },
    });

    if (!db || !db.page.workspace.members[0]) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (db.page.workspace.members[0].role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const lastOrder = db.rows[0]?.order ?? -1;
    const row = await prisma.databaseRow.create({
        data: { databaseId: dbId, order: lastOrder + 1 },
        include: { values: true },
    });

    return Response.json(row, { status: 201 });
}
