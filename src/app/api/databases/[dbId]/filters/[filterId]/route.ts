import { readBody } from "@/lib/api";
import { boardChanged } from "@/lib/board";
import { denyFilterEdit, filterWriteError } from "@/lib/board-filters";
import { databaseContent } from "@/lib/database-query";
import { prisma } from "@/lib/prisma";
import { updateFilterSchema } from "@/lib/validations/database";

type Ctx = { params: Promise<{ dbId: string; filterId: string }> };

/** Muda o nome do filtro salvo, o que ele filtra, ou os dois. */
export async function PATCH(req: Request, { params }: Ctx) {
    const { dbId, filterId } = await params;
    const denied = await denyFilterEdit(dbId);
    if (denied) return denied;

    const body = await readBody(req, updateFilterSchema);
    if (body.error) return body.error;
    const { name, criteria } = body.data;

    try {
        const filter = await prisma.$transaction(async (tx) => {
            const updated = await tx.boardFilter.update({
                where: { id: filterId, databaseId: dbId },
                data: { name, ...criteria },
                select: databaseContent.savedFilters.select,
            });
            await boardChanged(tx, dbId);
            return updated;
        });
        return Response.json(filter);
    } catch (e) {
        return filterWriteError(e);
    }
}

export async function DELETE(_req: Request, { params }: Ctx) {
    const { dbId, filterId } = await params;
    const denied = await denyFilterEdit(dbId);
    if (denied) return denied;

    try {
        await prisma.$transaction(async (tx) => {
            await tx.boardFilter.delete({ where: { id: filterId, databaseId: dbId } });
            await boardChanged(tx, dbId);
        });
        return Response.json({ ok: true });
    } catch (e) {
        return filterWriteError(e);
    }
}
