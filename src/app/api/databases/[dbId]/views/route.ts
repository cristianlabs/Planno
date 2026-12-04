import { auth } from "@/lib/auth";
import { newStatusProperty } from "@/lib/board";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string }> };

/** Adiciona a visão de quadro. Se a tabela não tem um campo de seleção, cria o "Status". */
export async function POST(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId } = await params;
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        include: {
            page: { include: { workspace: { include: { members: { where: { userId: session.user.id } } } } } },
            properties: { orderBy: { order: "asc" } },
            views: { orderBy: { order: "asc" } },
        },
    });

    if (!db || !db.page.workspace.members[0]) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (db.page.workspace.members[0].role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });
    if (db.views.some((v) => v.type === "KANBAN")) return Response.json({ error: "A tabela já tem um quadro" }, { status: 409 });

    const result = await prisma.$transaction(async (tx) => {
        const property = db.properties.some((p) => p.type === "SELECT")
            ? null
            : await tx.databaseProperty.create({
                data: { databaseId: dbId, ...newStatusProperty((db.properties.at(-1)?.order ?? -1) + 1) },
            });
        const view = await tx.databaseView.create({
            data: { databaseId: dbId, name: "Quadro", type: "KANBAN", order: (db.views.at(-1)?.order ?? -1) + 1 },
        });
        return { view, property };
    });

    return Response.json(result, { status: 201 });
}
