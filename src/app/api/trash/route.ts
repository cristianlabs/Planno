import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { TrashedCard } from "@/types/database";

/** Mais que isso, a tela mostra só os que foram para a lixeira por último. */
const LIMIT = 200;

/**
 * Cards na lixeira de um workspace (`?workspaceId=`), do mais recente ao mais antigo. Se o quadro
 * inteiro está na lixeira, os cards dele não aparecem: primeiro se restaura o quadro.
 */
export async function GET(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const workspaceId = new URL(req.url).searchParams.get("workspaceId") ?? "";
    const member = await prisma.workspaceMember.findFirst({ where: { workspaceId, userId: session.user.id }, select: { role: true } });
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    // Convidados não restauram nem apagam, então não há o que fazer com a lista.
    if (member.role === "GUEST") return Response.json({ cards: [], canPurge: false });

    const rows = await prisma.databaseRow.findMany({
        where: { deletedAt: { not: null }, database: { page: { workspaceId, deleted: false } } },
        orderBy: { deletedAt: "desc" },
        take: LIMIT,
        select: {
            id: true,
            databaseId: true,
            deletedAt: true,
            values: { where: { property: { type: "TITLE" } }, take: 1, select: { value: true } },
            database: { select: { page: { select: { id: true, title: true, icon: true } } } },
            activities: { where: { type: "TRASHED" }, orderBy: { createdAt: "desc" }, take: 1, select: { actor: { select: { name: true } } } },
        },
    });

    const cards = rows.map((row): TrashedCard => {
        const title = row.values[0]?.value;
        return {
            id: row.id,
            databaseId: row.databaseId,
            title: typeof title === "string" ? title : "",
            deletedAt: row.deletedAt!.toISOString(),
            deletedBy: row.activities[0]?.actor?.name ?? null,
            page: row.database.page,
        };
    });
    return Response.json({ cards, canPurge: ["OWNER", "ADMIN"].includes(member.role) });
}
