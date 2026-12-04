import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string }> };

export async function PUT(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId } = await params;
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        include: { page: { include: { workspace: { include: { members: { where: { userId: session.user.id } } } } } } },
    });

    if (!db || !db.page.workspace.members[0]) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (db.page.workspace.members[0].role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const { rowId, propertyId, value } = await req.json();

    const [row, property] = await Promise.all([
        prisma.databaseRow.findUnique({ where: { id: rowId, databaseId: dbId } }),
        prisma.databaseProperty.findUnique({ where: { id: propertyId, databaseId: dbId } }),
    ]);
    if (!row || !property) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const result = await prisma.databaseValue.upsert({
        where: { rowId_propertyId: { rowId, propertyId } },
        create: { rowId, propertyId, value },
        update: { value },
    });

    return Response.json(result);
}
