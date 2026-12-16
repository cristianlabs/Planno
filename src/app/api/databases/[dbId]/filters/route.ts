import { readBody } from "@/lib/api";
import { boardChanged } from "@/lib/board";
import { denyFilterEdit, filterWriteError } from "@/lib/board-filters";
import { databaseContent } from "@/lib/database-query";
import { prisma } from "@/lib/prisma";
import { createFilterSchema } from "@/lib/validations/database";

type Ctx = { params: Promise<{ dbId: string }> };

/** Salva um filtro com nome, para todos do quadro. */
export async function POST(req: Request, { params }: Ctx) {
    const { dbId } = await params;
    const denied = await denyFilterEdit(dbId);
    if (denied) return denied;

    const body = await readBody(req, createFilterSchema);
    if (body.error) return body.error;
    const { name, criteria } = body.data;

    try {
        const filter = await prisma.$transaction(async (tx) => {
            const created = await tx.boardFilter.create({
                data: { databaseId: dbId, name, ...criteria },
                select: databaseContent.savedFilters.select,
            });
            await boardChanged(tx, dbId);
            return created;
        });
        return Response.json(filter, { status: 201 });
    } catch (e) {
        return filterWriteError(e);
    }
}
