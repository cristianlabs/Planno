import type { Prisma } from "@prisma/client";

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
