import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { boardChanged, newStatusProperty } from "@/lib/board";
import { prisma } from "@/lib/prisma";
import { createViewSchema } from "@/lib/validations/database";

type Ctx = { params: Promise<{ dbId: string }> };

const VIEW = {
    KANBAN: { name: "Quadro", exists: "A tabela já tem um quadro" },
    CALENDAR: { name: "Calendário", exists: "A tabela já tem um calendário" },
} as const;

/**
 * Adiciona a visão de quadro ou de calendário. Se falta o campo que ela usa, cria: "Status" para o
 * quadro, "Prazo" para o calendário.
 */
export async function POST(req: Request, { params }: Ctx) {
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

    const body = await readBody(req, createViewSchema);
    if (body.error) return body.error;
    const { type } = body.data;
    if (db.views.some((v) => v.type === type)) return Response.json({ error: VIEW[type].exists }, { status: 409 });

    const nextOrder = (db.properties.at(-1)?.order ?? -1) + 1;
    const result = await prisma.$transaction(async (tx) => {
        const needed = type === "KANBAN" ? "SELECT" : "DATE";
        const property = db.properties.some((p) => p.type === needed)
            ? null
            : await tx.databaseProperty.create({
                data: {
                    databaseId: dbId,
                    ...(type === "KANBAN" ? newStatusProperty(nextOrder) : { name: "Prazo", type: "DATE" as const, order: nextOrder }),
                },
            });
        const view = await tx.databaseView.create({
            data: { databaseId: dbId, name: VIEW[type].name, type, order: (db.views.at(-1)?.order ?? -1) + 1 },
        });
        await boardChanged(tx, dbId);
        return { view, property };
    });

    return Response.json(result, { status: 201 });
}
