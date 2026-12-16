import { z } from "zod";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { recordActivity } from "@/lib/card-history";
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

const updateRowSchema = z.object({ hiddenFromDigest: z.boolean({ error: "Valor inválido" }) });

/** Tira o card do resumo semanal por e-mail, ou põe de volta. Só o proprietário do workspace decide. */
export async function PATCH(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId, rowId } = await params;
    const member = await getMember(dbId, session.user.id);
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role !== "OWNER") return Response.json({ error: "Só o proprietário tira cards do resumo" }, { status: 403 });

    const body = await readBody(req, updateRowSchema);
    if (body.error) return body.error;

    const { count } = await prisma.databaseRow.updateMany({
        where: { id: rowId, databaseId: dbId, deletedAt: null },
        data: { hiddenFromDigest: body.data.hiddenFromDigest },
    });
    if (count === 0) return Response.json({ error: "Não encontrado" }, { status: 404 });
    await boardChanged(prisma, dbId);
    return Response.json({ ok: true, hiddenFromDigest: body.data.hiddenFromDigest });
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
