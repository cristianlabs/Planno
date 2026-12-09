import { Prisma } from "@prisma/client";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { setValueSchema } from "@/lib/validations/database";

type Ctx = { params: Promise<{ dbId: string }> };

export async function PUT(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId } = await params;
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        include: { page: { include: { workspace: { include: { members: { include: { user: { select: { name: true } } } } } } } } },
    });

    const members = db?.page.workspace.members ?? [];
    const member = members.find((m) => m.userId === session.user.id);
    if (!db || !member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const body = await readBody(req, setValueSchema);
    if (body.error) return body.error;
    const { rowId, propertyId } = body.data;
    // Célula vazia: o banco guarda nulo, e não o texto "null".
    const value = body.data.value ?? Prisma.DbNull;
    const key = { rowId_propertyId: { rowId, propertyId } };

    const [row, property] = await Promise.all([
        prisma.databaseRow.findUnique({
            where: { id: rowId, databaseId: dbId },
            include: { values: { where: { OR: [{ propertyId }, { property: { type: "TITLE" } }] } } },
        }),
        prisma.databaseProperty.findUnique({ where: { id: propertyId, databaseId: dbId } }),
    ]);
    if (!row || !property) return Response.json({ error: "Não encontrado" }, { status: 404 });

    if (property.type === "PERSON") {
        const userIds = (list: unknown) => [...new Set(Array.isArray(list) ? list : [])].filter((id) => members.some((m) => m.userId === id)) as string[];
        const before = userIds(row.values.find((v) => v.propertyId === propertyId)?.value);
        const people = userIds(value);
        const title = row.values.find((v) => v.propertyId !== propertyId)?.value;

        const [result] = await prisma.$transaction([
            prisma.databaseValue.upsert({
                where: key,
                create: { rowId, propertyId, value: people },
                update: { value: people },
            }),
            // Quem deixou de ser responsável não precisa mais dos avisos do card.
            prisma.notification.deleteMany({
                where: {
                    type: { in: ["ASSIGNED", "DUE"] },
                    userId: { in: before.filter((id) => !people.includes(id)) },
                    data: { path: ["rowId"], equals: rowId },
                },
            }),
            prisma.notification.createMany({
                data: people
                    .filter((id) => !before.includes(id) && id !== session.user.id)
                    .map((userId) => ({
                        userId,
                        type: "ASSIGNED",
                        data: {
                            pageId: db.pageId,
                            rowId,
                            pageTitle: db.page.title,
                            authorName: member.user.name,
                            body: title ? String(title).slice(0, 200) : "Sem título",
                        },
                    })),
            }),
        ]);
        return Response.json(result);
    }

    const result = await prisma.databaseValue.upsert({
        where: key,
        create: { rowId, propertyId, value },
        update: { value },
    });

    return Response.json(result);
}
