import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/** Tempo para desistir de excluir um workspace, e para todos guardarem o que precisam. */
export const DAYS_TO_CANCEL = 7;

/**
 * Apaga workspaces com tudo dentro. Os arquivos dos anexos saem do armazenamento depois, pela rotina
 * deles. Os avisos do sino não têm ligação com a página no banco, então são apagados à parte.
 */
export async function deleteWorkspaces(tx: Prisma.TransactionClient, ids: string[]) {
    if (ids.length === 0) return;
    await tx.$executeRaw`
        DELETE FROM notifications
        WHERE data->>'pageId' IN (SELECT id FROM pages WHERE workspace_id = ANY(${ids}))
           OR data->>'eventId' IN (SELECT id FROM calendar_events WHERE workspace_id = ANY(${ids}))`;
    await tx.workspace.deleteMany({ where: { id: { in: ids } } });
}

/** Apaga os workspaces em que o prazo para desistir acabou. */
export async function deleteExpiredWorkspaces(now = new Date()) {
    const due = await prisma.workspace.findMany({ where: { deleteAt: { lte: now } }, select: { id: true } });
    const result = { deleted: 0, errors: [] as unknown[] };
    for (const { id } of due) {
        try {
            await prisma.$transaction(async (tx) => {
                // Trava e confere de novo: o proprietário pode ter desistido agora mesmo.
                const still = await tx.$queryRaw<unknown[]>`SELECT 1 FROM workspaces WHERE id = ${id} AND delete_at <= ${now} FOR UPDATE`;
                if (still.length === 0) return;
                await deleteWorkspaces(tx, [id]);
                result.deleted++;
            }, { timeout: 50_000 });
        } catch (e) {
            result.errors.push(e);
        }
    }
    return result;
}
