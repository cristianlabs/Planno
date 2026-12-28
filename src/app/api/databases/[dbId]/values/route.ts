import { Prisma } from "@prisma/client";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { recordValueChange } from "@/lib/card-history";
import { boardChanged } from "@/lib/board";
import { prisma } from "@/lib/prisma";
import { pushLater } from "@/lib/push";
import { statusChanged } from "@/lib/repeat-card";
import { statusProperty } from "@/lib/automations";
import { runAutomations, type AutomationEvent } from "@/lib/run-automations";
import { setValueSchema } from "@/lib/validations/database";
import type { DbProperty } from "@/types/database";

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
            where: { id: rowId, databaseId: dbId, deletedAt: null },
            include: { values: { where: { OR: [{ propertyId }, { property: { type: "TITLE" } }] } } },
        }),
        prisma.databaseProperty.findUnique({ where: { id: propertyId, databaseId: dbId } }),
    ]);
    if (!row || !property) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const people = new Map(members.map((m) => [m.userId, m.user.name]));
    const read = row.values.find((v) => v.propertyId === propertyId)?.value ?? null;
    const record = (tx: Prisma.TransactionClient, before: unknown, after: unknown) =>
        recordValueChange(tx, rowId, session.user.id, property, before, after, people);
    /** O valor de antes, com o card travado: se duas pessoas mudam o campo ao mesmo tempo, só uma delas o preencheu. */
    const lockedValue = async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw`SELECT id FROM database_rows WHERE id = ${rowId} FOR NO KEY UPDATE`;
        return (await tx.databaseValue.findUnique({ where: key }))?.value ?? null;
    };
    const run = (tx: Prisma.TransactionClient, event: AutomationEvent) =>
        runAutomations(tx, { databaseId: dbId, rowId, actorId: session.user.id, events: [event] });

    if (property.type === "PERSON") {
        const userIds = (list: unknown) => [...new Set(Array.isArray(list) ? list : [])].filter((id) => members.some((m) => m.userId === id)) as string[];
        const assigned = userIds(value);
        const title = row.values.find((v) => v.propertyId !== propertyId)?.value;

        const { notifications, ...saved } = await prisma.$transaction(async (tx) => {
            const previous = await lockedValue(tx);
            const before = userIds(previous);
            const saved = await tx.databaseValue.upsert({
                where: key,
                create: { rowId, propertyId, value: assigned },
                update: { value: assigned },
            });
            // Quem deixou de ser responsável não precisa mais dos avisos do card.
            await tx.notification.deleteMany({
                where: {
                    type: { in: ["ASSIGNED", "DUE"] },
                    userId: { in: before.filter((id) => !assigned.includes(id)) },
                    data: { path: ["rowId"], equals: rowId },
                },
            });
            const created = await tx.notification.createManyAndReturn({
                data: assigned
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
            });
            await record(tx, previous, assigned);
            const automations = before.length === 0 && assigned.length > 0
                ? await run(tx, { type: "ASSIGNED", propertyId, userIds: assigned })
                : null;
            await boardChanged(tx, dbId);
            return { ...saved, automated: automations?.changed ?? false, notifications: [...created, ...(automations?.notifications ?? [])] };
        });
        pushLater(notifications);
        return Response.json(saved);
    }

    const after = body.data.value ?? null;
    const result = await prisma.$transaction(async (tx) => {
        const previous = property.type === "CHECKBOX" ? await lockedValue(tx) : read;
        const saved = await tx.databaseValue.upsert({
            where: key,
            create: { rowId, propertyId, value },
            update: { value },
        });
        await record(tx, previous, after);
        const repeat = property.type === "SELECT"
            ? await statusChanged(tx, dbId, rowId, session.user.id, propertyId, previous, after)
            : null;
        // O card entrou numa coluna, ou a caixa mudou: as automações que esperam por isso agem agora.
        const entered = property.type === "SELECT" && typeof after === "string" && after !== previous
            && statusProperty((await tx.databaseProperty.findMany({ where: { databaseId: dbId } })) as DbProperty[])?.id === propertyId;
        const toggled = property.type === "CHECKBOX" && (previous === true) !== (after === true);
        const automations = entered ? await run(tx, { type: "ENTERED", optionId: after })
            : toggled ? await run(tx, { type: "CHECKED", propertyId, checked: after === true })
            : null;
        await boardChanged(tx, dbId);
        return { ...saved, repeat, automated: automations?.changed ?? false, notifications: automations?.notifications ?? [] };
    });

    const { notifications, ...saved } = result;
    pushLater(notifications);
    return Response.json(saved);
}
