import { auth } from "@/lib/auth";
import { createFromTemplate } from "@/lib/board-templates";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ templateId: string }> };

/** O modelo e quem pede, ou a resposta de erro. Só quem edita o workspace usa e exclui modelos. */
async function load(params: Ctx["params"]) {
    const session = await auth();
    if (!session?.user?.id) return { error: Response.json({ error: "Não autorizado" }, { status: 401 }) };

    const { templateId } = await params;
    const template = await prisma.boardTemplate.findUnique({
        where: { id: templateId },
        include: { workspace: { select: { members: { where: { userId: session.user.id }, select: { role: true } } } } },
    });
    const member = template?.workspace.members[0];
    if (!template || !member) return { error: Response.json({ error: "Este modelo não existe mais" }, { status: 404 }) };
    if (member.role === "GUEST") return { error: Response.json({ error: "Sem permissão" }, { status: 403 }) };
    return { template, userId: session.user.id };
}

/** Cria um quadro novo a partir do modelo e devolve a página dele. */
export async function POST(_req: Request, { params }: Ctx) {
    const { template, userId, error } = await load(params);
    if (error) return error;

    const pageId = await prisma.$transaction((tx) => createFromTemplate(tx, template, userId), { timeout: 30_000 });
    const page = await prisma.page.findUniqueOrThrow({
        where: { id: pageId },
        select: { id: true, title: true, icon: true, archived: true, deleted: true, parentId: true, createdAt: true, updatedAt: true, _count: { select: { children: true, blocks: true } } },
    });
    return Response.json({ ...page, favorite: false }, { status: 201 });
}

/** Exclui o modelo. Os quadros criados com ele continuam como estão. */
export async function DELETE(_req: Request, { params }: Ctx) {
    const { template, error } = await load(params);
    if (error) return error;
    await prisma.boardTemplate.deleteMany({ where: { id: template.id } });
    return Response.json({ ok: true });
}
