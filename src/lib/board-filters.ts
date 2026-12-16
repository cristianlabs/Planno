import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/** Resposta de erro se quem pede não pode mudar os filtros salvos do quadro. Convidado só usa. */
export async function denyFilterEdit(dbId: string) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const member = await prisma.workspaceMember.findFirst({
        where: { userId: session.user.id, workspace: { pages: { some: { database: { id: dbId } } } } },
        select: { role: true },
    });
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });
    return null;
}

/** Erros do banco ao gravar um filtro: nome repetido, ou filtro que não é deste quadro. */
export function filterWriteError(e: unknown) {
    const code = e instanceof Prisma.PrismaClientKnownRequestError ? e.code : null;
    if (code === "P2002") return Response.json({ error: "Já existe um filtro com esse nome" }, { status: 409 });
    if (code === "P2025") return Response.json({ error: "Não encontrado" }, { status: 404 });
    throw e;
}
