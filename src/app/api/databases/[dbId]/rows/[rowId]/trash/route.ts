import { auth } from "@/lib/auth";
import { recordActivity } from "@/lib/card-history";
import { boardChanged } from "@/lib/board";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string; rowId: string }> };

const notFound = () => Response.json({ error: "Não encontrado" }, { status: 404 });

const getMember = (dbId: string, userId: string) =>
    prisma.workspaceMember.findFirst({
        where: { userId, workspace: { pages: { some: { database: { id: dbId } } } } },
        select: { role: true },
    });

/** Restaura um card da lixeira, na coluna e na posição em que ele estava. */
export async function PATCH(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId, rowId } = await params;
    const member = await getMember(dbId, session.user.id);
    if (!member) return notFound();
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const restored = await prisma.$transaction(async (tx) => {
        const { count } = await tx.databaseRow.updateMany({
            where: { id: rowId, databaseId: dbId, deletedAt: { not: null } },
            data: { deletedAt: null },
        });
        if (count === 0) return false;
        await recordActivity(tx, rowId, session.user.id, "RESTORED");
        await boardChanged(tx, dbId);
        return true;
    });
    return restored ? Response.json({ ok: true }) : notFound();
}

/** Apaga de vez um card que já está na lixeira, com tudo dele. Como nas páginas, só proprietários e administradores. */
export async function DELETE(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId, rowId } = await params;
    const member = await getMember(dbId, session.user.id);
    if (!member) return notFound();
    if (!["OWNER", "ADMIN"].includes(member.role)) return Response.json({ error: "Sem permissão" }, { status: 403 });

    const removed = await prisma.$transaction(async (tx) => {
        const { count } = await tx.databaseRow.deleteMany({ where: { id: rowId, databaseId: dbId, deletedAt: { not: null } } });
        // As notificações guardam trechos dos comentários do card, então somem junto com ele.
        if (count > 0) await tx.notification.deleteMany({ where: { data: { path: ["rowId"], equals: rowId } } });
        return count > 0;
    });
    return removed ? Response.json({ ok: true }) : notFound();
}
