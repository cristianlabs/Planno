import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { z } from "zod";

type Ctx = { params: Promise<{ dbId: string }> };

const createSchema = z.object({
    values: z.array(z.object({ propertyId: z.string(), value: z.string() })).default([]),
});

const moveSchema = z.object({
    rowId: z.string(),
    propertyId: z.string(),
    value: z.string().nullable(),
    rowIds: z.array(z.string()),
});

async function getDatabase(dbId: string, userId: string) {
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        include: {
            page: { include: { workspace: { include: { members: { where: { userId } } } } } },
            properties: { select: { id: true } },
            rows: { orderBy: { order: "asc" }, select: { id: true, order: true } },
        },
    });
    return { db, member: db?.page.workspace.members[0] ?? null };
}

export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId } = await params;
    const { db, member } = await getDatabase(dbId, session.user.id);
    if (!db || !member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const body = createSchema.safeParse(await req.json().catch(() => ({})));
    if (!body.success) return Response.json({ error: "Dados inválidos" }, { status: 422 });
    const { values } = body.data;
    if (values.some((v) => !db.properties.some((p) => p.id === v.propertyId)))
        return Response.json({ error: "Campo não encontrado" }, { status: 404 });

    const row = await prisma.databaseRow.create({
        data: {
            databaseId: dbId,
            order: (db.rows.at(-1)?.order ?? -1) + 1,
            values: { create: values },
        },
        include: { values: true },
    });

    return Response.json(row, { status: 201 });
}

/** Move um card: grava a coluna e a nova ordem juntas. */
export async function PATCH(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId } = await params;
    const { db, member } = await getDatabase(dbId, session.user.id);
    if (!db || !member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const body = moveSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return Response.json({ error: "Dados inválidos" }, { status: 422 });
    const { rowId, propertyId, value, rowIds } = body.data;
    if (!db.rows.some((r) => r.id === rowId) || !db.properties.some((p) => p.id === propertyId))
        return Response.json({ error: "Não encontrado" }, { status: 404 });

    // Linhas criadas por outra pessoa enquanto esta tela estava aberta vão para o fim.
    const known = new Map(db.rows.map((r) => [r.id, r.order]));
    const listed = [...new Set(rowIds)].filter((id) => known.has(id));
    const ordered = [...listed, ...db.rows.map((r) => r.id).filter((id) => !listed.includes(id))];

    await prisma.$transaction([
        prisma.databaseValue.upsert({
            where: { rowId_propertyId: { rowId, propertyId } },
            create: { rowId, propertyId, value: value ?? undefined },
            update: { value: value ?? Prisma.DbNull },
        }),
        ...ordered.flatMap((id, order) =>
            known.get(id) === order ? [] : [prisma.databaseRow.update({ where: { id }, data: { order } })]
        ),
    ]);

    return Response.json({ ok: true });
}
