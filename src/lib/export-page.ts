import { cardsTable, type CardsTable } from "@/lib/export";
import type { EditorNode } from "@/lib/markdown";
import { prisma } from "@/lib/prisma";

export interface ExportPage {
    title: string;
    icon: string | null;
    updatedAt: Date;
    doc: EditorNode | null;
    /** Os cards, quando a página é um quadro ou tabela. */
    cards: CardsTable | null;
}

/** O que se exporta de uma página, se `userId` é membro do workspace dela. */
export async function loadExportPage(pageId: string, userId: string): Promise<ExportPage | null> {
    const page = await prisma.page.findFirst({
        where: { id: pageId, workspace: { members: { some: { userId } } } },
        select: {
            title: true,
            icon: true,
            updatedAt: true,
            workspaceId: true,
            blocks: { where: { type: "TEXT" }, orderBy: { order: "asc" }, take: 1, select: { content: true } },
            database: {
                select: {
                    properties: { orderBy: { order: "asc" }, select: { id: true, name: true, type: true, config: true } },
                    rows: { where: { deletedAt: null }, orderBy: { order: "asc" }, select: { values: { select: { propertyId: true, value: true } } } },
                },
            },
        },
    });
    if (!page) return null;

    let cards: CardsTable | null = null;
    if (page.database) {
        const members = page.database.properties.some((p) => p.type === "PERSON")
            ? await prisma.workspaceMember.findMany({ where: { workspaceId: page.workspaceId }, select: { user: { select: { id: true, name: true } } } })
            : [];
        cards = cardsTable(page.database.properties, page.database.rows, new Map(members.map((m) => [m.user.id, m.user.name])));
    }

    return {
        title: page.title,
        icon: page.icon,
        updatedAt: page.updatedAt,
        doc: (page.blocks[0]?.content as unknown as EditorNode | undefined) ?? null,
        cards,
    };
}
