import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Só os campos que a tela da tabela e do quadro usa. Com 1.000 cards, os campos que sobravam
 * (ids repetidos e datas de cada valor) eram quase metade dos dados enviados junto com a página.
 */
export const databaseContent = {
    version: true,
    properties: { orderBy: { order: "asc" }, select: { id: true, name: true, type: true, order: true, config: true } },
    views: { orderBy: { order: "asc" }, select: { id: true, name: true, type: true, order: true, config: true } },
    savedFilters: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, person: true, tag: true, due: true } },
    rows: {
        where: { deletedAt: null },
        orderBy: { order: "asc" },
        select: {
            id: true,
            order: true,
            hiddenFromDigest: true,
            repeat: true,
            repeatDay: true,
            values: { select: { propertyId: true, value: true } },
            checklist: { orderBy: { order: "asc" }, select: { id: true, text: true, done: true, order: true } },
        },
    },
} satisfies Prisma.DatabaseSelect;

/** Quadros com mais cards que isto abrem só com os primeiros e buscam o resto logo depois. */
export const FULL_BOARD_LIMIT = 200;
/** Cards por coluna, e da tabela, que vão na primeira tela. É o que elas mostram antes do "Ver mais". */
const PREVIEW_PER_COLUMN = 20;

/**
 * O quadro para a primeira tela. Até FULL_BOARD_LIMIT cards, vai inteiro. Acima disso, vão só os
 * primeiros de cada coluna (do primeiro campo de seleção, como no quadro), os primeiros da tabela e o
 * card aberto pelo link (`cardId`), com `partial: true`: a tela busca o resto assim que abre. Assim a
 * página não chega com todos os cards dentro do HTML.
 */
export async function boardForPage(databaseId: string, cardId?: string | null) {
    const total = await prisma.databaseRow.count({ where: { databaseId, deletedAt: null } });
    if (total <= FULL_BOARD_LIMIT) {
        const db = await prisma.database.findUnique({ where: { id: databaseId }, select: { id: true, pageId: true, ...databaseContent } });
        return db && { ...db, partial: false };
    }

    const preview = await prisma.$queryRaw<{ id: string }[]>`
        WITH status AS (
            SELECT id FROM database_properties WHERE database_id = ${databaseId} AND type = 'SELECT' ORDER BY "order", id LIMIT 1
        )
        SELECT id FROM (
            SELECT r.id,
                row_number() OVER (PARTITION BY v.value ORDER BY r."order", r.id) AS in_column,
                row_number() OVER (ORDER BY r."order", r.id) AS in_table
            FROM database_rows r
            LEFT JOIN database_values v ON v.row_id = r.id AND v.property_id = (SELECT id FROM status)
            WHERE r.database_id = ${databaseId} AND r.deleted_at IS NULL
        ) ranked
        WHERE in_column <= ${PREVIEW_PER_COLUMN} OR in_table <= ${PREVIEW_PER_COLUMN} OR id = ${cardId ?? ""}`;
    const { rows, ...rest } = databaseContent;
    const db = await prisma.database.findUnique({
        where: { id: databaseId },
        select: { id: true, pageId: true, ...rest, rows: { ...rows, where: { ...rows.where, id: { in: preview.map((r) => r.id) } } } },
    });
    return db && { ...db, partial: true };
}
