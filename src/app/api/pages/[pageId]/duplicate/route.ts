import { auth } from "@/lib/auth";
import { duplicatePage, MAX_DUPLICATE_PAGES, pageTree } from "@/lib/duplicate";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ pageId: string }> };

/** Duplica a página com o conteúdo, a tabela ou o quadro e as subpáginas. A cópia fica ao lado da original. */
export async function POST(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;
    const page = await prisma.page.findFirst({
        where: { id: pageId, deleted: false },
        select: { workspace: { select: { members: { where: { userId: session.user.id }, select: { role: true } } } } },
    });
    const member = page?.workspace.members[0];
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    if ((await pageTree(prisma, pageId)).length > MAX_DUPLICATE_PAGES)
        return Response.json(
            { error: `A página tem mais de ${MAX_DUPLICATE_PAGES} subpáginas e não pode ser duplicada de uma vez`, code: "TOO_MANY_PAGES" },
            { status: 422 }
        );

    const copyId = await prisma.$transaction((tx) => duplicatePage(tx, pageId, session.user!.id!), { timeout: 30_000 });
    const copy = await prisma.page.findUniqueOrThrow({
        where: { id: copyId },
        select: { id: true, title: true, icon: true, archived: true, deleted: true, parentId: true, createdAt: true, updatedAt: true, _count: { select: { children: true, blocks: true } } },
    });
    return Response.json({ ...copy, favorite: false }, { status: 201 });
}
