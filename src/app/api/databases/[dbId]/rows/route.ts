import { auth } from "@/lib/auth";
import { boardChanged } from "@/lib/board";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import type { DbProperty } from "@/types/database";
import { z } from "zod";
import { CELL_TOO_LARGE, MAX_CELL_BYTES } from "@/lib/limits";
import { renumberRows as renumber } from "@/lib/duplicate";
import { statusChanged } from "@/lib/repeat-card";
import { peopleOf, recordActivity, recordValueChange } from "@/lib/card-history";
import { statusProperty } from "@/lib/automations";
import { pushLater } from "@/lib/push";
import { runAutomations, type AutomationEvent } from "@/lib/run-automations";

type Ctx = { params: Promise<{ dbId: string }> };

const createSchema = z.object({
    values: z.array(z.object({ propertyId: z.string(), value: z.string().max(MAX_CELL_BYTES, CELL_TOO_LARGE) })).max(100).default([]),
});

const moveSchema = z.object({
    rowId: z.string(),
    propertyId: z.string(),
    value: z.string().max(200).nullable(),
    /** Card logo acima, na coluna de destino. */
    afterId: z.string().nullish(),
    /** Card logo abaixo, na coluna de destino. Usado quando o card vai para o topo. */
    beforeId: z.string().nullish(),
});

type Tx = Prisma.TransactionClient;

/**
 * Posição entre dois cards: o meio do caminho entre eles, sem mexer em nenhum outro.
 * Devolve null quando os dois já estão colados e não cabe um número entre eles.
 */
async function positionFor(tx: Tx, dbId: string, rowId: string, afterId?: string | null, beforeId?: string | null) {
    const others = { databaseId: dbId, id: { not: rowId } };
    const find = (id?: string | null) =>
        id ? tx.databaseRow.findFirst({ where: { ...others, id }, select: { order: true } }) : null;
    const [after, before] = await Promise.all([find(afterId), find(beforeId)]);

    let low: number | undefined;
    let high: number | undefined;
    if (after) {
        low = after.order;
        high = (await tx.databaseRow.findFirst({
            where: { ...others, order: { gt: low } }, orderBy: { order: "asc" }, select: { order: true },
        }))?.order;
    } else if (before) {
        high = before.order;
        low = (await tx.databaseRow.findFirst({
            where: { ...others, order: { lt: high } }, orderBy: { order: "desc" }, select: { order: true },
        }))?.order;
    } else {
        return undefined; // Sem vizinhos conhecidos: o card fica onde estava.
    }

    if (low === undefined) return high! - 1;
    if (high === undefined) return low + 1;
    const middle = (low + high) / 2;
    return middle > low && middle < high ? middle : null;
}

async function getDatabase(dbId: string, userId: string) {
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        include: {
            page: { include: { workspace: { include: { members: { where: { userId } } } } } },
            properties: { select: { id: true, name: true, type: true, order: true, config: true } },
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

    const last = await prisma.databaseRow.findFirst({
        where: { databaseId: dbId }, orderBy: { order: "desc" }, select: { order: true },
    });
    // Criado já numa coluna (o "+" no pé dela) também conta como entrar nela.
    const status = statusProperty(db.properties as DbProperty[]);
    const column = values.find((v) => v.propertyId === status?.id)?.value;
    const events: AutomationEvent[] = [{ type: "CREATED" }, ...(column ? [{ type: "ENTERED" as const, optionId: column }] : [])];

    const { row, notifications } = await prisma.$transaction(async (tx) => {
        const created = await tx.databaseRow.create({
            data: {
                databaseId: dbId,
                order: (last?.order ?? -1) + 1,
                values: { create: values },
            },
            include: { values: true },
        });
        await recordActivity(tx, created.id, session.user.id, "CREATED");
        const automations = await runAutomations(tx, { databaseId: dbId, rowId: created.id, actorId: session.user.id, events });
        await boardChanged(tx, dbId);
        // Com o que as automações preencheram.
        const row = automations.changed
            ? await tx.databaseRow.findUniqueOrThrow({ where: { id: created.id }, include: { values: true } })
            : created;
        return { row, notifications: automations.notifications };
    });

    pushLater(notifications);
    return Response.json(row, { status: 201 });
}

/** Move um card: grava a coluna e a posição dele juntas. Os outros cards não são regravados. */
export async function PATCH(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId } = await params;
    const { db, member } = await getDatabase(dbId, session.user.id);
    if (!db || !member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const body = moveSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return Response.json({ error: "Dados inválidos" }, { status: 422 });
    const { rowId, propertyId, value, afterId, beforeId } = body.data;
    const row = await prisma.databaseRow.findUnique({
        where: { id: rowId, databaseId: dbId, deletedAt: null },
        select: { id: true, values: { where: { propertyId }, select: { value: true } } },
    });
    const property = db.properties.find((p) => p.id === propertyId);
    if (!row || !property) return Response.json({ error: "Não encontrado" }, { status: 404 });
    const people = property.type === "PERSON" ? await peopleOf(prisma, dbId) : new Map<string, string>();

    const before = row.values[0]?.value ?? null;
    const entered = value !== null && value !== before && statusProperty(db.properties as DbProperty[])?.id === propertyId;
    const { order, repeat, automated, notifications } = await prisma.$transaction(async (tx) => {
        await recordValueChange(tx, rowId, session.user.id, property, row.values[0]?.value ?? null, value, people);
        await tx.databaseValue.upsert({
            where: { rowId_propertyId: { rowId, propertyId } },
            create: { rowId, propertyId, value: value ?? undefined },
            update: { value: value ?? Prisma.DbNull },
        });
        let position = await positionFor(tx, dbId, rowId, afterId, beforeId);
        if (position === null) {
            await renumber(tx, dbId);
            position = await positionFor(tx, dbId, rowId, afterId, beforeId);
        }
        if (position !== undefined && position !== null)
            await tx.databaseRow.update({ where: { id: rowId }, data: { order: position } });
        const repeat = await statusChanged(tx, dbId, rowId, session.user.id, propertyId, before, value);
        const automations = entered
            ? await runAutomations(tx, { databaseId: dbId, rowId, actorId: session.user.id, events: [{ type: "ENTERED", optionId: value }] })
            : null;
        await boardChanged(tx, dbId);
        return { order: position ?? undefined, repeat, automated: automations?.changed ?? false, notifications: automations?.notifications ?? [] };
    });

    pushLater(notifications);
    return Response.json({ ok: true, order, repeat, automated });
}
