import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { boardChanged } from "@/lib/board";
import { clip, recordActivity } from "@/lib/card-history";
import { checklistAccess, checklistItemSelect, createChecklistItemSchema, MAX_CHECKLIST_ITEMS } from "@/lib/checklist";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string; rowId: string }> };

/** Adiciona um item no fim da checklist do card. */
export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId, rowId } = await params;
    const access = await checklistAccess(dbId, rowId, session.user.id);
    if (!access) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (!access.canEdit) return Response.json({ error: "Sem permissão" }, { status: 403 });

    const body = await readBody(req, createChecklistItemSchema);
    if (body.error) return body.error;

    const [count, last] = await Promise.all([
        prisma.checklistItem.count({ where: { rowId } }),
        prisma.checklistItem.findFirst({ where: { rowId }, orderBy: { order: "desc" }, select: { order: true } }),
    ]);
    if (count >= MAX_CHECKLIST_ITEMS) {
        return Response.json({ error: `A checklist aceita até ${MAX_CHECKLIST_ITEMS} itens` }, { status: 422 });
    }

    const item = await prisma.$transaction(async (tx) => {
        const created = await tx.checklistItem.create({
            data: { rowId, text: body.data.text, order: (last?.order ?? -1) + 1 },
            select: checklistItemSelect,
        });
        await recordActivity(tx, rowId, session.user.id, "CHECKLIST_ADDED", { text: clip(created.text) });
        await boardChanged(tx, dbId);
        return created;
    });
    return Response.json(item, { status: 201 });
}
