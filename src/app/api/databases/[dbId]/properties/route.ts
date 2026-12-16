import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { boardChanged } from "@/lib/board";
import { prisma } from "@/lib/prisma";
import { createPropertySchema } from "@/lib/validations/database";

type Ctx = { params: Promise<{ dbId: string }> };

export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId } = await params;
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        include: {
            page: { include: { workspace: { include: { members: { where: { userId: session.user.id } } } } } },
            properties: { orderBy: { order: "desc" }, take: 1 },
        },
    });

    if (!db || !db.page.workspace.members[0]) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (db.page.workspace.members[0].role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const body = await readBody(req, createPropertySchema);
    if (body.error) return body.error;
    const { name, type } = body.data;
    const lastOrder = db.properties[0]?.order ?? -1;

    const property = await prisma.databaseProperty.create({
        data: { databaseId: dbId, name, type, order: lastOrder + 1 },
    });
    await boardChanged(prisma, dbId);

    return Response.json(property, { status: 201 });
}
