import { z } from "zod";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { recordActivity } from "@/lib/card-history";
import { CARD_REPEATS } from "@/lib/card-repeat";
import { boardChanged } from "@/lib/board";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string; rowId: string }> };

async function getMember(dbId: string, userId: string) {
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        include: { page: { include: { workspace: { include: { members: { where: { userId } } } } } } },
    });
    return db?.page.workspace.members[0] ?? null;
}

const updateRowSchema = z.object({
    hiddenFromDigest: z.boolean({ error: "Valor inválido" }).optional(),
    /** Repetição do card; null: não repete. */
    repeat: z.enum(CARD_REPEATS, { error: "Repetição inválida" }).nullable().optional(),
}).refine((data) => data.hiddenFromDigest !== undefined || data.repeat !== undefined, "Nada para mudar");

/**
 * Muda a repetição do card, ou tira o card do resumo semanal por e-mail. Quem edita o quadro define a
 * repetição; o resumo, só o proprietário do workspace.
 */
export async function PATCH(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId, rowId } = await params;
    const member = await getMember(dbId, session.user.id);
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const body = await readBody(req, updateRowSchema);
    if (body.error) return body.error;

    const { hiddenFromDigest, repeat } = body.data;
    if (hiddenFromDigest !== undefined && member.role !== "OWNER")
        return Response.json({ error: "Só o proprietário tira cards do resumo" }, { status: 403 });

    const found = await prisma.$transaction(async (tx) => {
        const row = await tx.databaseRow.findFirst({ where: { id: rowId, databaseId: dbId, deletedAt: null }, select: { repeat: true } });
        if (!row) return false;
        const changed = repeat !== undefined && repeat !== row.repeat;
        await tx.databaseRow.update({
            where: { id: rowId },
            data: { hiddenFromDigest, ...(changed && { repeat, repeatDay: null }) },
        });
        if (changed) await recordActivity(tx, rowId, session.user.id, "REPEAT", { repeat });
        await boardChanged(tx, dbId);
        return true;
    });
    if (!found) return Response.json({ error: "Não encontrado" }, { status: 404 });
    return Response.json({ ok: true, ...body.data });
}

/** Manda o card para a lixeira. Apagar de vez e restaurar ficam em `trash/route.ts`. */
export async function DELETE(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId, rowId } = await params;
    const member = await getMember(dbId, session.user.id);
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const trashed = await prisma.$transaction(async (tx) => {
        const { count } = await tx.databaseRow.updateMany({
            where: { id: rowId, databaseId: dbId, deletedAt: null },
            data: { deletedAt: new Date() },
        });
        if (count === 0) return false;
        await recordActivity(tx, rowId, session.user.id, "TRASHED");
        await boardChanged(tx, dbId);
        return true;
    });
    if (!trashed) return Response.json({ error: "Não encontrado" }, { status: 404 });
    return Response.json({ ok: true });
}
