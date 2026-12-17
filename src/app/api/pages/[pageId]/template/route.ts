import { Prisma } from "@prisma/client";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { MAX_TEMPLATE_CARDS, templateContent } from "@/lib/board-templates";
import { prisma } from "@/lib/prisma";
import { createTemplateSchema } from "@/lib/validations/database";

type Ctx = { params: Promise<{ pageId: string }> };

/** Salva o quadro da página como modelo, para todos do workspace. */
export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;
    const page = await prisma.page.findFirst({
        where: { id: pageId, deleted: false, workspace: { members: { some: { userId: session.user.id } } } },
        select: {
            icon: true,
            workspaceId: true,
            database: { select: { id: true, _count: { select: { rows: { where: { deletedAt: null } } } } } },
            workspace: { select: { members: { where: { userId: session.user.id }, select: { role: true } } } },
        },
    });
    if (!page?.database) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (page.workspace.members[0].role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const body = await readBody(req, createTemplateSchema);
    if (body.error) return body.error;
    const { name, withCards, replace } = body.data;
    const { workspaceId, icon, database } = page;
    if (withCards && database._count.rows > MAX_TEMPLATE_CARDS)
        return Response.json({ error: `Um modelo pode ter até ${MAX_TEMPLATE_CARDS} cards. Salve sem os cards ou duplique a página.` }, { status: 422 });

    const content = await templateContent(prisma, database.id, withCards);
    const data = { icon, content: content as unknown as Prisma.InputJsonObject, cardCount: content.rows.length };
    const select = { id: true, name: true } as const;
    try {
        const template = replace
            ? await prisma.boardTemplate.upsert({
                where: { workspaceId_name: { workspaceId, name } }, create: { workspaceId, name, ...data }, update: data, select,
            })
            : await prisma.boardTemplate.create({ data: { workspaceId, name, ...data }, select });
        return Response.json(template, { status: 201 });
    } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
            return Response.json({ error: "Já existe um modelo com esse nome", code: "NAME_TAKEN" }, { status: 409 });
        throw e;
    }
}
