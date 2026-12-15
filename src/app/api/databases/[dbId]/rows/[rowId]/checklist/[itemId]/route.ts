import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { checklistAccess, checklistItemSelect, updateChecklistItemSchema } from "@/lib/checklist";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string; rowId: string; itemId: string }> };

async function access(dbId: string, rowId: string) {
    const session = await auth();
    if (!session?.user?.id) return { error: Response.json({ error: "Não autorizado" }, { status: 401 }) };
    const found = await checklistAccess(dbId, rowId, session.user.id);
    if (!found) return { error: Response.json({ error: "Não encontrado" }, { status: 404 }) };
    if (!found.canEdit) return { error: Response.json({ error: "Sem permissão" }, { status: 403 }) };
    return {};
}

/** Marca, desmarca, renomeia ou muda a posição de um item. */
export async function PATCH(req: Request, { params }: Ctx) {
    const { dbId, rowId, itemId } = await params;
    const { error } = await access(dbId, rowId);
    if (error) return error;

    const body = await readBody(req, updateChecklistItemSchema);
    if (body.error) return body.error;

    // O item precisa ser deste card: o id de um item de outro card não serve.
    const { count } = await prisma.checklistItem.updateMany({ where: { id: itemId, rowId }, data: body.data });
    if (count === 0) return Response.json({ error: "Não encontrado" }, { status: 404 });
    return Response.json(await prisma.checklistItem.findUnique({ where: { id: itemId }, select: checklistItemSelect }));
}

export async function DELETE(_req: Request, { params }: Ctx) {
    const { dbId, rowId, itemId } = await params;
    const { error } = await access(dbId, rowId);
    if (error) return error;

    const { count } = await prisma.checklistItem.deleteMany({ where: { id: itemId, rowId } });
    if (count === 0) return Response.json({ error: "Não encontrado" }, { status: 404 });
    return Response.json({ ok: true });
}
