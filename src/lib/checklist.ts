import { z } from "zod";
import { prisma } from "@/lib/prisma";

export { MAX_CHECKLIST_ITEMS } from "@/lib/checklist-limits";

const text = z.string().trim().min(1, "Escreva o item").max(500, "Item muito longo");

export const createChecklistItemSchema = z.object({ text });

export const updateChecklistItemSchema = z
    .object({
        text,
        done: z.boolean(),
        /** Nova posição, entre a dos vizinhos; quem calcula é a tela. */
        order: z.number().finite(),
    })
    .partial()
    .refine((d) => Object.keys(d).length > 0, "Nada para mudar");

export const checklistItemSelect = { id: true, text: true, done: true, order: true } as const;

/**
 * O card, se for da tabela da URL, não estiver na lixeira e a pessoa participar do workspace. `canEdit` é falso para
 * convidados, que só veem a checklist.
 */
export async function checklistAccess(dbId: string, rowId: string, userId: string) {
    const row = await prisma.databaseRow.findFirst({
        where: { id: rowId, databaseId: dbId, deletedAt: null },
        select: { id: true, database: { select: { page: { select: { workspace: { select: { members: { where: { userId }, select: { role: true } } } } } } } } },
    });
    const member = row?.database.page.workspace.members[0];
    if (!row || !member) return null;
    return { rowId: row.id, canEdit: member.role !== "GUEST" };
}
