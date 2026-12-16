import { auth } from "@/lib/auth";
import { boardChanged } from "@/lib/board";
import { recordActivity, rowTitle } from "@/lib/card-history";
import { databaseContent } from "@/lib/database-query";
import { duplicateRow } from "@/lib/duplicate";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string; rowId: string }> };

/** Duplica o card logo abaixo dele, com valores, checklist e anexos. */
export async function POST(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId, rowId } = await params;
    const member = await prisma.workspaceMember.findFirst({
        where: { userId: session.user.id, workspace: { pages: { some: { database: { id: dbId } } } } },
        select: { role: true },
    });
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const copyId = await prisma.$transaction(async (tx) => {
        const id = await duplicateRow(tx, dbId, rowId);
        if (!id) return null;
        await recordActivity(tx, id, session.user.id, "CREATED", { copyOf: await rowTitle(tx, rowId) });
        await boardChanged(tx, dbId);
        return id;
    });
    if (!copyId) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const row = await prisma.databaseRow.findUniqueOrThrow({ where: { id: copyId }, select: databaseContent.rows.select });
    return Response.json(row, { status: 201 });
}
