import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { boardChanged } from "@/lib/board";
import { clip, recordActivity } from "@/lib/card-history";
import { checklistAccess, checklistItemSelect, updateChecklistItemSchema } from "@/lib/checklist";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string; rowId: string; itemId: string }> };

async function access(dbId: string, rowId: string) {
    const session = await auth();
    if (!session?.user?.id) return { error: Response.json({ error: "Não autorizado" }, { status: 401 }) };
    const found = await checklistAccess(dbId, rowId, session.user.id);
    if (!found) return { error: Response.json({ error: "Não encontrado" }, { status: 404 }) };
    if (!found.canEdit) return { error: Response.json({ error: "Sem permissão" }, { status: 403 }) };
    return { userId: session.user.id };
}

/** Marca, desmarca, renomeia ou muda a posição de um item. */
export async function PATCH(req: Request, { params }: Ctx) {
    const { dbId, rowId, itemId } = await params;
    const { error, userId } = await access(dbId, rowId);
    if (error) return error;

    const body = await readBody(req, updateChecklistItemSchema);
    if (body.error) return body.error;

    // O item precisa ser deste card: o id de um item de outro card não serve.
    const updated = await prisma.$transaction(async (tx) => {
        const before = await tx.checklistItem.findFirst({ where: { id: itemId, rowId }, select: { text: true, done: true } });
        if (!before) return null;
        const item = await tx.checklistItem.update({ where: { id: itemId }, data: body.data, select: checklistItemSelect });
        // Mudar só a posição não entra no histórico.
        if (item.text !== before.text)
            await recordActivity(tx, rowId, userId, "CHECKLIST_RENAMED", { from: clip(before.text), to: clip(item.text) });
        if (item.done !== before.done)
            await recordActivity(tx, rowId, userId, item.done ? "CHECKLIST_DONE" : "CHECKLIST_UNDONE", { text: clip(item.text) });
        await boardChanged(tx, dbId);
        return item;
    });
    if (!updated) return Response.json({ error: "Não encontrado" }, { status: 404 });
    return Response.json(updated);
}

export async function DELETE(_req: Request, { params }: Ctx) {
    const { dbId, rowId, itemId } = await params;
    const { error, userId } = await access(dbId, rowId);
    if (error) return error;

    const removed = await prisma.$transaction(async (tx) => {
        const item = await tx.checklistItem.findFirst({ where: { id: itemId, rowId }, select: { text: true } });
        if (!item) return false;
        await tx.checklistItem.delete({ where: { id: itemId } });
        await recordActivity(tx, rowId, userId, "CHECKLIST_REMOVED", { text: clip(item.text) });
        await boardChanged(tx, dbId);
        return true;
    });
    if (!removed) return Response.json({ error: "Não encontrado" }, { status: 404 });
    return Response.json({ ok: true });
}
