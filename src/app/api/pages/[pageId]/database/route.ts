import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ pageId: string }> };

export async function POST(_req: Request, { params }: Ctx) {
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

    const db = await prisma.$transaction(async (tx) => {
        await tx.page.update({ where: { id: pageId }, data: { isDatabase: true } });

        const database = await tx.database.create({
            data: {
                pageId,
                properties: {
                    createMany: {
                        data: [
                            { name: "Nome", type: "TITLE", order: 0 },
                        ],
                    },
                },
                views: {
                    createMany: {
                        data: [{ name: "Tabela", type: "TABLE", order: 0 }],
                    },
                },
            },
            include: {
                properties: { orderBy: { order: "asc" } },
                views: { orderBy: { order: "asc" } },
                rows: true,
            },
        });
        return database;
    });
    return Response.json(db, {status: 201});
}