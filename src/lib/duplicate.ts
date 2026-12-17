import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/** Uma página com mais subpáginas do que isso não é duplicada de uma vez. */
export const MAX_DUPLICATE_PAGES = 100;

/** "Plano" vira "Plano (cópia)". Um título vazio fica vazio. */
export const copyTitle = (title: string) => (title.trim() ? `${title} (cópia)` : title);

interface RowToCopy {
    id: string;
    order: number;
    repeat: string | null;
    repeatDay: number | null;
    values: { propertyId: string; value: Prisma.JsonValue }[];
    checklist: { text: string; done: boolean; order: number }[];
}

const rowToCopy = {
    id: true,
    order: true,
    repeat: true,
    repeatDay: true,
    values: { select: { propertyId: true, value: true } },
    checklist: { select: { text: true, done: true, order: true } },
} satisfies Prisma.DatabaseRowSelect;

const json = (v: Prisma.JsonValue) => (v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue));

/**
 * Copia cards para a tabela `databaseId`: valores, checklist e anexos. Comentários não vão junto.
 * `propertyIds` troca o campo antigo pelo novo quando a tabela inteira foi copiada.
 * Devolve o id novo de cada card copiado.
 */
async function copyRows(tx: Tx, databaseId: string, rows: (RowToCopy & { newOrder?: number })[], propertyIds?: Map<string, string>) {
    if (rows.length === 0) return new Map<string, string>();
    const ids = new Map(rows.map((r) => [r.id, randomUUID()]));
    const prop = (id: string) => propertyIds?.get(id) ?? id;

    await tx.databaseRow.createMany({
        data: rows.map((r) => ({ id: ids.get(r.id)!, databaseId, order: r.newOrder ?? r.order, repeat: r.repeat, repeatDay: r.repeatDay })),
    });
    await tx.databaseValue.createMany({
        data: rows.flatMap((r) => r.values.map((v) => ({ rowId: ids.get(r.id)!, propertyId: prop(v.propertyId), value: json(v.value) }))),
    });
    await tx.checklistItem.createMany({
        data: rows.flatMap((r) => r.checklist.map((c) => ({ rowId: ids.get(r.id)!, text: c.text, done: c.done, order: c.order }))),
    });
    // Um arquivo do armazenamento é só citado de novo; um que está no banco é copiado lá dentro.
    const oldIds = [...ids.keys()];
    const newIds = [...ids.values()];
    await tx.$executeRaw`
        INSERT INTO attachments (id, name, mime_type, size, data, file_key, workspace_id, row_id, created_at)
        SELECT gen_random_uuid()::text, a.name, a.mime_type, a.size, a.data, a.file_key, a.workspace_id, m.new_id, now()
        FROM attachments a
        JOIN unnest(${oldIds}::text[], ${newIds}::text[]) AS m(old_id, new_id) ON a.row_id = m.old_id
        ORDER BY a.created_at`;
    return ids;
}

/** Renumera os cards da tabela (0, 1, 2…), mantendo a ordem. Só quando acaba o espaço entre dois. */
export function renumberRows(tx: Tx, databaseId: string) {
    return tx.$executeRaw`
        UPDATE database_rows r SET "order" = n.pos
        FROM (SELECT id, row_number() OVER (ORDER BY "order", id) - 1 AS pos FROM database_rows WHERE database_id = ${databaseId}) n
        WHERE r.id = n.id`;
}

/** Posição logo depois do card: entre ele e o seguinte. null quando não cabe um número entre os dois. */
async function positionAfter(tx: Tx, databaseId: string, rowId: string) {
    const row = await tx.databaseRow.findUniqueOrThrow({ where: { id: rowId }, select: { order: true } });
    const next = await tx.databaseRow.findFirst({
        where: { databaseId, order: { gt: row.order } }, orderBy: { order: "asc" }, select: { order: true },
    });
    if (!next) return row.order + 1;
    const middle = (row.order + next.order) / 2;
    return middle > row.order && middle < next.order ? middle : null;
}

/**
 * Duplica um card logo abaixo dele, com "(cópia)" no título. Devolve null se o card não é da tabela ou está na lixeira.
 * Quem fica escondido do resumo semanal é o original; a cópia volta a aparecer. Ela também não se repete,
 * para a rotina não passar a nascer em dobro.
 */
export async function duplicateRow(tx: Tx, databaseId: string, rowId: string) {
    const row = await tx.databaseRow.findFirst({ where: { id: rowId, databaseId, deletedAt: null }, select: rowToCopy });
    if (!row) return null;
    const title = await tx.databaseProperty.findFirst({ where: { databaseId, type: "TITLE" }, select: { id: true } });

    let order = await positionAfter(tx, databaseId, rowId);
    if (order === null) {
        await renumberRows(tx, databaseId);
        order = (await positionAfter(tx, databaseId, rowId))!;
    }

    const values = row.values.map((v) =>
        v.propertyId === title?.id && typeof v.value === "string" ? { ...v, value: copyTitle(v.value) } : v
    );
    const ids = await copyRows(tx, databaseId, [{ ...row, values, newOrder: order, repeat: null, repeatDay: null }]);
    return ids.get(rowId)!;
}

/** A página e as subpáginas dela que não estão na lixeira, com as mães antes das filhas. */
export async function pageTree(tx: Tx, rootId: string, limit = MAX_DUPLICATE_PAGES) {
    const ids = [rootId];
    for (let level = [rootId]; level.length > 0 && ids.length <= limit; ) {
        const children = await tx.page.findMany({ where: { parentId: { in: level }, deleted: false }, select: { id: true } });
        level = children.map((c) => c.id);
        ids.push(...level);
    }
    return ids;
}

/**
 * Duplica a página com o texto, a tabela ou o quadro (campos, visões, filtros salvos e cards) e as subpáginas.
 * A cópia fica ao lado da original, com "(cópia)" no título. Comentários, favoritos e eventos
 * ligados à página não vão junto. Devolve o id da cópia.
 */
export async function duplicatePage(tx: Tx, rootId: string, userId: string) {
    const ids = await pageTree(tx, rootId);
    const pages = await tx.page.findMany({
        where: { id: { in: ids } },
        select: {
            id: true, title: true, icon: true, cover: true, archived: true, isDatabase: true, workspaceId: true, parentId: true,
            blocks: { select: { type: true, order: true, content: true } },
            database: {
                select: {
                    properties: { select: { id: true, name: true, type: true, order: true, config: true } },
                    views: { select: { name: true, type: true, order: true, config: true } },
                    savedFilters: { select: { name: true, person: true, tag: true, due: true, createdAt: true } },
                    rows: { where: { deletedAt: null }, select: rowToCopy },
                },
            },
        },
    });
    const byId = new Map(pages.map((p) => [p.id, p]));
    const newIds = new Map(ids.map((id) => [id, randomUUID()]));

    for (const id of ids) {
        const page = byId.get(id)!;
        const isRoot = id === rootId;
        await tx.page.create({
            data: {
                id: newIds.get(id),
                title: isRoot ? copyTitle(page.title) : page.title,
                icon: page.icon,
                cover: page.cover,
                // A cópia da página principal aparece na lista, mesmo que a original esteja arquivada.
                archived: isRoot ? false : page.archived,
                isDatabase: page.isDatabase,
                workspaceId: page.workspaceId,
                parentId: isRoot ? page.parentId : newIds.get(page.parentId!),
                createdById: userId,
                updatedById: userId,
                blocks: { createMany: { data: page.blocks.map((b) => ({ ...b, content: b.content as Prisma.InputJsonValue })) } },
            },
        });

        const db = page.database;
        if (!db) continue;
        const propertyIds = new Map(db.properties.map((p) => [p.id, randomUUID()]));
        const { id: databaseId } = await tx.database.create({
            data: {
                pageId: newIds.get(id)!,
                properties: { createMany: { data: db.properties.map((p) => ({ ...p, id: propertyIds.get(p.id), config: json(p.config) })) } },
                views: { createMany: { data: db.views.map((v) => ({ ...v, config: json(v.config) })) } },
                savedFilters: { createMany: { data: db.savedFilters } },
            },
            select: { id: true },
        });
        await copyRows(tx, databaseId, db.rows, propertyIds);
    }
    return newIds.get(rootId)!;
}
