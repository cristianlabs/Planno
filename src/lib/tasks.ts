import type { Prisma } from "@prisma/client";
import { cardDueDate, cardStatus, cellValue, isDoneColumn } from "@/lib/cards";
import { prisma } from "@/lib/prisma";
import type { DbProperty } from "@/types/database";

/**
 * Cards em que a pessoa é responsável e que não estão numa coluna de concluídos.
 * Sem workspaceId, vale para todos os workspaces de que ela ainda é membro.
 */
export async function openTasks(userId: string, workspaceId?: string) {
    const page: Prisma.PageWhereInput = {
        deleted: false,
        archived: false,
        ...(workspaceId ? { workspaceId } : { workspace: { members: { some: { userId } } } }),
    };
    const rows = await prisma.databaseRow.findMany({
        where: {
            deletedAt: null,
            database: { page },
            values: { some: { property: { type: "PERSON" }, value: { array_contains: [userId] } } },
        },
        include: {
            values: true,
            database: { include: { page: { select: { id: true, title: true, workspace: { select: { name: true } } } }, properties: { orderBy: { order: "asc" } } } },
        },
        orderBy: [{ databaseId: "asc" }, { order: "asc" }],
    });

    return rows
        .map((row) => {
            const properties = row.database.properties as DbProperty[];
            const title = cellValue(row, properties.find((p) => p.type === "TITLE")?.id ?? "");
            return {
                id: row.id,
                title: title ? String(title) : "Sem título",
                page: row.database.page,
                status: cardStatus(row, properties),
                due: cardDueDate(row, properties),
                hiddenFromDigest: row.hiddenFromDigest,
            };
        })
        .filter((task) => !task.status || !isDoneColumn(task.status));
}

/**
 * Cards de todos os quadros do workspace com prazo entre `from` e `to` ("2026-12-01"), para o calendário.
 * Com pageId, só os do quadro daquela página. Inclui os concluídos, marcados como `done`.
 */
export async function datedCards(workspaceId: string, from: string, to: string, pageId?: string) {
    const rows = await prisma.databaseRow.findMany({
        where: {
            deletedAt: null,
            database: { page: { workspaceId, deleted: false, archived: false, ...(pageId && { id: pageId }) } },
            values: { some: { property: { type: "DATE" } } },
        },
        include: {
            values: true,
            database: { include: { page: { select: { id: true, title: true, icon: true } }, properties: { orderBy: { order: "asc" } } } },
        },
        orderBy: [{ databaseId: "asc" }, { order: "asc" }],
    });

    return rows.flatMap((row) => {
        const properties = row.database.properties as DbProperty[];
        const due = cardDueDate(row, properties);
        if (!due || due < from || due > to) return [];
        const dateProperty = properties.find((p) => p.type === "DATE")!;
        const title = cellValue(row, properties.find((p) => p.type === "TITLE")?.id ?? "");
        const status = cardStatus(row, properties);
        return [{
            id: row.id,
            title: title ? String(title) : "Sem título",
            due,
            done: status ? isDoneColumn(status) : false,
            page: row.database.page,
            // Para o calendário mudar o prazo quando o card é arrastado para outro dia.
            databaseId: row.databaseId,
            datePropertyId: dateProperty.id,
        }];
    });
}
