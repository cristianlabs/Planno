import { Prisma } from "@prisma/client";
import { isDoneColumn } from "@/lib/cards";
import { prisma } from "@/lib/prisma";
import type { SelectOption } from "@/types/database";

interface CardRow {
    id: string;
    databaseId: string;
    hiddenFromDigest: boolean;
    title: unknown;
    due: string | null;
    status: unknown;
    statusPropertyId: string | null;
    datePropertyId: string | null;
    pageId: string;
    pageTitle: string;
    pageIcon: string | null;
    workspaceName: string;
}

interface CardFilter {
    /** Quadros destes workspaces. */
    workspaces: Prisma.Sql;
    /** Só o quadro desta página. */
    pageId?: string;
    /** Só os cards em que esta pessoa é responsável. */
    assignedTo?: string;
    /** Só os com prazo entre estas datas ("2026-12-01"), inclusive. */
    due?: { from: string; to: string };
}

/**
 * Cards dos quadros, já com título, prazo e status, filtrados no banco. Como nas telas dos quadros,
 * o título, o prazo e o status são os primeiros campos de cada tipo (título, data, seleção).
 */
async function findCards({ workspaces, pageId, assignedTo, due }: CardFilter) {
    // Primeiro os quadros e seus campos principais: os cards só são lidos nesses quadros.
    const rows = await prisma.$queryRaw<CardRow[]>`
        WITH boards AS MATERIALIZED (
            SELECT d.id, p.id AS page_id, p.title AS page_title, p.icon AS page_icon, w.name AS workspace_name,
                (SELECT id FROM database_properties WHERE database_id = d.id AND type = 'TITLE' ORDER BY "order", id LIMIT 1) AS title_prop,
                (SELECT id FROM database_properties WHERE database_id = d.id AND type = 'DATE' ORDER BY "order", id LIMIT 1) AS date_prop,
                (SELECT id FROM database_properties WHERE database_id = d.id AND type = 'SELECT' ORDER BY "order", id LIMIT 1) AS status_prop
            FROM databases d
            JOIN pages p ON p.id = d.page_id AND NOT p.deleted AND NOT p.archived
            JOIN workspaces w ON w.id = p.workspace_id
            WHERE p.workspace_id IN (${workspaces}) ${pageId ? Prisma.sql`AND p.id = ${pageId}` : Prisma.empty}
        )
        SELECT r.id, r.database_id AS "databaseId", r.hidden_from_digest AS "hiddenFromDigest",
            tv.value AS title, dv.value #>> '{}' AS due, sv.value AS status,
            b.status_prop AS "statusPropertyId", b.date_prop AS "datePropertyId",
            b.page_id AS "pageId", b.page_title AS "pageTitle", b.page_icon AS "pageIcon", b.workspace_name AS "workspaceName"
        FROM boards b
        JOIN database_rows r ON r.database_id = b.id AND r.deleted_at IS NULL
        ${due ? Prisma.sql`JOIN` : Prisma.sql`LEFT JOIN`} database_values dv ON dv.row_id = r.id AND dv.property_id = b.date_prop
        LEFT JOIN database_values tv ON tv.row_id = r.id AND tv.property_id = b.title_prop
        LEFT JOIN database_values sv ON sv.row_id = r.id AND sv.property_id = b.status_prop
        WHERE true
            ${due ? Prisma.sql`AND dv.value #>> '{}' BETWEEN ${due.from} AND ${due.to}` : Prisma.empty}
            ${assignedTo
                ? Prisma.sql`AND EXISTS (
                    SELECT 1 FROM database_values pv JOIN database_properties pp ON pp.id = pv.property_id
                    WHERE pv.row_id = r.id AND pp.type = 'PERSON' AND pv.value @> ${JSON.stringify([assignedTo])}::jsonb)`
                : Prisma.empty}
        ORDER BY r.database_id, r."order"`;

    // As opções de status uma vez por quadro, e não repetidas em cada card.
    const statusIds = [...new Set(rows.flatMap((r) => (r.statusPropertyId ? [r.statusPropertyId] : [])))];
    const statusFields = statusIds.length
        ? await prisma.databaseProperty.findMany({ where: { id: { in: statusIds } }, select: { id: true, config: true } })
        : [];
    const optionsOf = new Map(
        statusFields.map((f) => [f.id, ((f.config as { options?: SelectOption[] } | null)?.options ?? []) as SelectOption[]])
    );

    return rows.map(({ statusPropertyId, ...row }) => {
        const status = (statusPropertyId ? optionsOf.get(statusPropertyId) : undefined)?.find((o) => o.id === row.status);
        return {
            ...row,
            title: row.title ? String(row.title) : "Sem título",
            // Só datas no formato do campo de data, como nas telas dos quadros.
            due: typeof row.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.due) ? row.due : null,
            status,
            done: status ? isDoneColumn(status) : false,
        };
    });
}

/**
 * Cards em que a pessoa é responsável e que não estão numa coluna de concluídos.
 * Sem workspaceId, vale para todos os workspaces de que ela ainda é membro. Com `due`, só os com
 * prazo nesse intervalo.
 */
export async function openTasks(userId: string, workspaceId?: string, due?: { from: string; to: string }) {
    const workspaces = workspaceId
        ? Prisma.sql`SELECT workspace_id FROM workspace_members WHERE user_id = ${userId} AND workspace_id = ${workspaceId}`
        : Prisma.sql`SELECT workspace_id FROM workspace_members WHERE user_id = ${userId}`;
    const cards = await findCards({ workspaces, assignedTo: userId, due });
    return cards
        .filter((card) => !card.done)
        .map((card) => ({
            id: card.id,
            title: card.title,
            page: { id: card.pageId, title: card.pageTitle, workspace: { name: card.workspaceName } },
            status: card.status,
            due: card.due,
            hiddenFromDigest: card.hiddenFromDigest,
        }));
}

/**
 * Cards de todos os quadros do workspace com prazo entre `from` e `to` ("2026-12-01"), para o calendário.
 * Com pageId, só os do quadro daquela página. Inclui os concluídos, marcados como `done`.
 */
export async function datedCards(workspaceId: string, from: string, to: string, pageId?: string) {
    const cards = await findCards({ workspaces: Prisma.sql`${workspaceId}`, pageId, due: { from, to } });
    return cards.flatMap((card) =>
        card.due
            ? [{
                id: card.id,
                title: card.title,
                due: card.due,
                done: card.done,
                page: { id: card.pageId, title: card.pageTitle, icon: card.pageIcon },
                // Para o calendário mudar o prazo quando o card é arrastado para outro dia.
                databaseId: card.databaseId,
                datePropertyId: card.datePropertyId!,
            }]
            : []
    );
}
