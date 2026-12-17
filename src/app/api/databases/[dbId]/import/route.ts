import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { boardChanged } from "@/lib/board";
import { convertColumn } from "@/lib/import-cards";
import { prisma } from "@/lib/prisma";
import { importSchema } from "@/lib/validations/database";
import type { PropertyConfig } from "@/types/database";

type Ctx = { params: Promise<{ dbId: string }> };

/**
 * Importa uma planilha: cada linha vira um card no fim do quadro. Entra tudo ou nada. Os responsáveis
 * não recebem um aviso por card, para uma planilha grande não encher o sino de ninguém.
 */
export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });
    const userId = session.user.id;

    const { dbId } = await params;
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        select: {
            page: { select: { workspace: { select: { members: { select: { userId: true, role: true, user: { select: { name: true } } } } } } } },
        },
    });
    const members = db?.page.workspace.members ?? [];
    const member = members.find((m) => m.userId === userId);
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const body = await readBody(req, importSchema);
    if (body.error) return body.error;
    const { columns, rows } = body.data;
    const usedIds = columns.flatMap((c) => ("propertyId" in c.target ? [c.target.propertyId] : []));
    if (new Set(usedIds).size !== usedIds.length)
        return Response.json({ error: "Duas colunas foram para o mesmo campo" }, { status: 422 });
    const people = members.map((m) => ({ id: m.userId, name: m.user.name }));

    const imported = await prisma.$transaction(async (tx) => {
        // Trava os campos até o fim: quem criar uma opção ao mesmo tempo espera, e nenhuma se perde.
        await tx.$queryRaw`SELECT id FROM database_properties WHERE database_id = ${dbId} ORDER BY id FOR UPDATE`;
        const properties = await tx.databaseProperty.findMany({ where: { databaseId: dbId } });
        if (usedIds.some((id) => !properties.some((p) => p.id === id))) return null;

        const last = await tx.databaseRow.findFirst({ where: { databaseId: dbId }, orderBy: { order: "desc" }, select: { order: true } });
        const firstOrder = Math.floor(last?.order ?? -1) + 1;
        const rowIds = rows.map(() => randomUUID());
        const values: Prisma.DatabaseValueCreateManyInput[] = [];
        let nextProperty = Math.max(-1, ...properties.map((p) => p.order)) + 1;

        for (const [i, { name, target }] of columns.entries()) {
            const property = "propertyId" in target ? properties.find((p) => p.id === target.propertyId)! : null;
            const config = (property?.config ?? {}) as PropertyConfig;
            const before = config.options ?? [];
            const type = "create" in target ? target.create : property!.type;
            const column = convertColumn(type, rows.map((row) => row[i]), before, people);

            const newConfig = { ...config, options: column.options } as unknown as Prisma.InputJsonObject;
            let propertyId = property?.id;
            if (!propertyId) {
                const created = await tx.databaseProperty.create({
                    data: { databaseId: dbId, name, type, order: nextProperty++, config: column.options.length > 0 ? newConfig : undefined },
                });
                propertyId = created.id;
            } else if (column.options.length > before.length) {
                await tx.databaseProperty.update({ where: { id: propertyId }, data: { config: newConfig } });
            }
            column.values.forEach((value, row) => {
                if (value !== null) values.push({ rowId: rowIds[row], propertyId: propertyId!, value });
            });
        }

        await tx.databaseRow.createMany({ data: rowIds.map((id, i) => ({ id, databaseId: dbId, order: firstOrder + i })) });
        await tx.databaseValue.createMany({ data: values });
        await tx.cardActivity.createMany({ data: rowIds.map((rowId) => ({ rowId, actorId: userId, type: "CREATED", data: {} })) });
        await boardChanged(tx, dbId);
        return rowIds.length;
    }, { timeout: 60_000 });

    if (imported === null)
        return Response.json({ error: "Um dos campos escolhidos não existe mais. Confira as colunas e tente de novo." }, { status: 409 });
    return Response.json({ imported }, { status: 201 });
}
