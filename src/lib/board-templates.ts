import { randomUUID } from "node:crypto";
import { Prisma, type PropertyType, type ViewType } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/** Um modelo é um ponto de partida: com mais cards que isto, o quadro é para ser duplicado. */
export const MAX_TEMPLATE_CARDS = 500;

/** O que muda a cada uso. Uma data ou um responsável do quadro antigo já nasceria errado no novo. */
const LEFT_OUT: PropertyType[] = ["PERSON", "DATE"];

/** Conteúdo de um modelo. `key` é o id que o campo tinha no quadro de origem, só para ligar os valores a ele. */
interface TemplateContent {
    properties: { key: string; name: string; type: PropertyType; order: number; config: Prisma.JsonValue }[];
    views: { name: string; type: ViewType; order: number; config: Prisma.JsonValue }[];
    savedFilters: { name: string; person: string; tag: string; due: string }[];
    rows: { values: { key: string; value: Prisma.JsonValue }[]; checklist: string[]; /** Falta nos modelos salvos antes de existir a repetição. */ repeat?: string | null }[];
}

const json = (v: Prisma.JsonValue) => (v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue));

/** Fotografa o quadro para um modelo. Comentários, anexos, histórico e cards na lixeira ficam de fora. */
export async function templateContent(tx: Tx, databaseId: string, withCards: boolean): Promise<TemplateContent> {
    const db = await tx.database.findUniqueOrThrow({
        where: { id: databaseId },
        select: {
            properties: { orderBy: { order: "asc" }, select: { id: true, name: true, type: true, order: true, config: true } },
            views: { orderBy: { order: "asc" }, select: { name: true, type: true, order: true, config: true } },
            savedFilters: { orderBy: { createdAt: "asc" }, select: { name: true, person: true, tag: true, due: true } },
        },
    });
    const rows = withCards
        ? await tx.databaseRow.findMany({
            where: { databaseId, deletedAt: null },
            orderBy: { order: "asc" },
            select: {
                repeat: true,
                values: { where: { property: { type: { notIn: LEFT_OUT } } }, select: { propertyId: true, value: true } },
                checklist: { orderBy: { order: "asc" }, select: { text: true } },
            },
        })
        : [];
    return {
        properties: db.properties.map(({ id, ...property }) => ({ key: id, ...property })),
        views: db.views,
        savedFilters: db.savedFilters,
        rows: rows.map((row) => ({
            values: row.values.filter((v) => v.value !== null).map((v) => ({ key: v.propertyId, value: v.value })),
            checklist: row.checklist.map((item) => item.text),
            repeat: row.repeat,
        })),
    };
}

/** Cria uma página com um quadro novo a partir do modelo. Os itens das checklists começam por fazer. */
export async function createFromTemplate(tx: Tx, template: { name: string; icon: string | null; workspaceId: string; content: unknown }, userId: string) {
    const content = template.content as TemplateContent;
    const ids = new Map(content.properties.map((p) => [p.key, randomUUID()]));
    const { id: pageId, database } = await tx.page.create({
        data: {
            title: template.name,
            icon: template.icon,
            workspaceId: template.workspaceId,
            isDatabase: true,
            createdById: userId,
            updatedById: userId,
            database: {
                create: {
                    properties: { createMany: { data: content.properties.map(({ key, config, ...p }) => ({ ...p, id: ids.get(key), config: json(config) })) } },
                    views: { createMany: { data: content.views.map((v) => ({ ...v, config: json(v.config) })) } },
                },
            },
        },
        select: { id: true, database: { select: { id: true } } },
    });
    const databaseId = database!.id;

    // A tela mostra os filtros na ordem de criação: um milissegundo entre eles mantém a do modelo.
    const now = Date.now();
    await tx.boardFilter.createMany({ data: content.savedFilters.map((f, i) => ({ ...f, databaseId, createdAt: new Date(now + i) })) });

    const rows = content.rows.map((row, order) => ({ ...row, id: randomUUID(), order }));
    await tx.databaseRow.createMany({ data: rows.map(({ id, order, repeat }) => ({ id, databaseId, order, repeat })) });
    await tx.databaseValue.createMany({
        data: rows.flatMap((row) => row.values.map((v) => ({ rowId: row.id, propertyId: ids.get(v.key)!, value: json(v.value) }))),
    });
    await tx.checklistItem.createMany({ data: rows.flatMap((row) => row.checklist.map((text, order) => ({ rowId: row.id, text, order }))) });
    await tx.cardActivity.createMany({ data: rows.map((row) => ({ rowId: row.id, actorId: userId, type: "CREATED", data: {} })) });
    return pageId;
}
