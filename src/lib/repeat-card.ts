import { Prisma } from "@prisma/client";
import { recordActivity, rowTitle } from "@/lib/card-history";
import { isCardRepeat, nextDue } from "@/lib/card-repeat";
import { cardDueDate, isDoneColumn, localDate } from "@/lib/cards";
import type { DbProperty } from "@/types/database";

type Tx = Prisma.TransactionClient;

/** O que aconteceu com a repetição quando o card mudou de coluna. A tela usa para avisar e se atualizar. */
export type RepeatResult = { created: string; due: string | null } | { undone: true } | null;

/**
 * Chame depois de gravar a mudança de um campo, na mesma transação. Se o card foi concluído e se
 * repete, cria o próximo; se foi reaberto, desfaz o próximo, desde que ninguém tenha mexido nele.
 */
export async function statusChanged(
    tx: Tx, databaseId: string, rowId: string, actorId: string | null, propertyId: string, before: unknown, after: unknown
): Promise<RepeatResult> {
    if (before === after) return null;
    const properties = (await tx.databaseProperty.findMany({ where: { databaseId }, orderBy: { order: "asc" } })) as DbProperty[];
    const status = properties.find((p) => p.type === "SELECT");
    if (status?.id !== propertyId) return null;

    const options = status.config?.options ?? [];
    const isDone = (value: unknown) => options.some((o) => o.id === value && isDoneColumn(o));
    if (isDone(before) === isDone(after)) return null;
    return isDone(after) ? createNext(tx, databaseId, rowId, actorId, properties, status) : undoNext(tx, rowId);
}

async function createNext(tx: Tx, databaseId: string, rowId: string, actorId: string | null, properties: DbProperty[], status: DbProperty): Promise<RepeatResult> {
    const row = await tx.databaseRow.findUniqueOrThrow({
        where: { id: rowId },
        select: {
            repeat: true, repeatDay: true, hiddenFromDigest: true,
            values: { select: { propertyId: true, value: true } },
            checklist: { orderBy: { order: "asc" }, select: { text: true, order: true } },
        },
    });
    if (!isCardRepeat(row.repeat)) return null;
    // A repetição passa para o card novo. Se duas pessoas concluem ao mesmo tempo, só uma consegue tirá-la daqui.
    const { count } = await tx.databaseRow.updateMany({ where: { id: rowId, repeat: row.repeat }, data: { repeat: null, repeatDay: null } });
    if (count === 0) return null;

    const due = cardDueDate(row, properties);
    const dateProperty = properties.find((p) => p.type === "DATE");
    const next = nextDue(row.repeat, due, localDate(), row.repeatDay);
    const shift = due ? Date.parse(next.due) - Date.parse(due) : null;
    const members = new Set((await tx.workspaceMember.findMany({
        where: { workspace: { pages: { some: { database: { id: databaseId } } } } }, select: { userId: true },
    })).map((m) => m.userId));
    const firstColumn = status.config?.options?.find((o) => !isDoneColumn(o));

    const values = new Map<string, Prisma.InputJsonValue>();
    for (const { propertyId, value } of row.values) {
        const type = properties.find((p) => p.id === propertyId)?.type;
        if (value === null || propertyId === status.id) continue;
        // Caixas marcadas são o que foi feito desta vez, como a checklist.
        if (type === "CHECKBOX") continue;
        if (type === "PERSON") {
            values.set(propertyId, Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && members.has(id)) : []);
        } else if (type === "DATE") {
            // Outras datas do card andam o mesmo tanto que o prazo. Sem prazo, não há como saber.
            const ms = typeof value === "string" ? Date.parse(value) : NaN;
            if (shift !== null && !Number.isNaN(ms)) values.set(propertyId, new Date(ms + shift).toISOString().slice(0, 10));
        } else {
            values.set(propertyId, value as Prisma.InputJsonValue);
        }
    }
    if (dateProperty) values.set(dateProperty.id, next.due);
    if (firstColumn) values.set(status.id, firstColumn.id);

    const last = await tx.databaseRow.findFirst({ where: { databaseId }, orderBy: { order: "desc" }, select: { order: true } });
    const { id } = await tx.databaseRow.create({
        data: {
            databaseId,
            order: (last?.order ?? -1) + 1,
            repeat: row.repeat,
            repeatDay: next.day,
            repeatOfId: rowId,
            hiddenFromDigest: row.hiddenFromDigest,
            values: { create: [...values].map(([propertyId, value]) => ({ propertyId, value })) },
            checklist: { create: row.checklist },
        },
        select: { id: true },
    });
    await recordActivity(tx, id, actorId, "CREATED", { repeatOf: await rowTitle(tx, rowId) });
    return { created: id, due: dateProperty ? next.due : null };
}

/** Card solto em "Feito" por engano: ao tirar de lá, o próximo some e a repetição volta para este. */
async function undoNext(tx: Tx, rowId: string): Promise<RepeatResult> {
    const next = await tx.databaseRow.findFirst({
        where: {
            repeatOfId: rowId,
            deletedAt: null,
            repeat: { not: null },
            // Só se continua como nasceu: o histórico guarda qualquer mudança de campo, checklist ou anexo.
            activities: { none: { type: { not: "CREATED" } } },
            comments: { none: {} },
            attachments: { none: {} },
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, repeat: true, repeatDay: true },
    });
    if (!next) return null;
    const { count } = await tx.databaseRow.deleteMany({ where: { id: next.id } });
    if (count === 0) return null;
    await tx.notification.deleteMany({ where: { data: { path: ["rowId"], equals: next.id } } });
    await tx.databaseRow.update({ where: { id: rowId }, data: { repeat: next.repeat, repeatDay: next.repeatDay } });
    return { undone: true };
}
