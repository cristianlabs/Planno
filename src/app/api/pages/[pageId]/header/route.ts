import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ pageId: string }> };

/** Só o título e o ícone: é o que as páginas abertas perguntam a cada poucos segundos. */
export async function GET(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;
    const page = await prisma.page.findFirst({
        where: { id: pageId, workspace: { members: { some: { userId: session.user.id } } } },
        select: { title: true, icon: true },
    });
    return page ? Response.json(page) : Response.json({ error: "Não encontrado" }, { status: 404 });
}
