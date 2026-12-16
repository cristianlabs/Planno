import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { newStatusProperty } from "@/lib/board";
import { prisma } from "@/lib/prisma";
import { createDatabaseSchema } from "@/lib/validations/database";

type Ctx = { params: Promise<{ pageId: string }> };

export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();

    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;

    const page = await prisma.page.findUnique({
        where: { id: pageId },
        include: { workspace: { include: { members: { where: { userId: session.user.id } } } } },
    });

    if (!page || !page.workspace.members[0]) return Response.json({ error: "Não encontrado" }, { status: 404 });

    if (page.workspace.members[0].role === "GUEST") return Response.json({ error: "sem permissão" }, { status: 403 });

    if (page.isDatabase) return Response.json({ error: "Já é um banco de dados" }, { status: 400 });

    const body = await readBody(req, createDatabaseSchema);
    if (body.error) return body.error;
    const isBoard = body.data.template === "board";

    const db = await prisma.$transaction(async (tx) => {
        await tx.page.update({ where: { id: pageId }, data: { isDatabase: true } });

        const database = await tx.database.create({
            data: {
                pageId,
                properties: {
                    createMany: {
                        data: [
                            { name: "Nome", type: "TITLE", order: 0 },
                            ...(isBoard
                                ? [
                                    newStatusProperty(1),
                                    { name: "Responsável", type: "PERSON" as const, order: 2 },
                                    { name: "Descrição", type: "TEXT" as const, order: 3 },
                                    { name: "Prazo", type: "DATE" as const, order: 4 },
                                    { name: "Etiquetas", type: "MULTI_SELECT" as const, order: 5 },
                                ]
                                : []),
                        ],
                    },
                },
                views: {
                    createMany: {
                        data: [
                            ...(isBoard ? [{ name: "Quadro", type: "KANBAN" as const, order: 0 }] : []),
                            { name: "Tabela", type: "TABLE", order: 1 },
                            ...(isBoard ? [{ name: "Calendário", type: "CALENDAR" as const, order: 2 }] : []),
                        ],
                    },
                },
            },
            include: {
                properties: { orderBy: { order: "asc" } },
                views: { orderBy: { order: "asc" } },
                savedFilters: true,
                rows: true,
            },
        });
        return database;
    });
    return Response.json(db, {status: 201});
}