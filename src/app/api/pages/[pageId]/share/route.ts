import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { publicPath } from "@/lib/share";
import { newToken } from "@/lib/token";

type Ctx = { params: Promise<{ pageId: string }> };

/** A página, se quem pede pode publicá-la: membro do workspace que não é convidado. */
async function editable(pageId: string, userId: string) {
    const page = await prisma.page.findFirst({
        where: { id: pageId, deleted: false },
        select: { shareToken: true, workspace: { select: { members: { where: { userId }, select: { role: true } } } } },
    });
    const member = page?.workspace.members[0];
    if (!member) return { error: Response.json({ error: "Não encontrado" }, { status: 404 }) };
    if (member.role === "GUEST") return { error: Response.json({ error: "Sem permissão" }, { status: 403 }) };
    return { page };
}

/** Publica a página: cria o link público, ou devolve o que já existe. */
export async function POST(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;
    const { page, error } = await editable(pageId, session.user.id);
    if (error) return error;

    let token = page.shareToken;
    if (!token) {
        // Dois cliques ao mesmo tempo ficam com o mesmo link: só grava se ainda não houver um.
        await prisma.page.updateMany({ where: { id: pageId, shareToken: null }, data: { shareToken: newToken() } });
        token = (await prisma.page.findUniqueOrThrow({ where: { id: pageId }, select: { shareToken: true } })).shareToken!;
    }
    return Response.json({ shareToken: token, path: publicPath(token) });
}

/** Tira a página do ar: o link deixa de abrir. Publicar de novo cria outro link. */
export async function DELETE(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;
    const { error } = await editable(pageId, session.user.id);
    if (error) return error;

    await prisma.page.update({ where: { id: pageId }, data: { shareToken: null } });
    return Response.json({ shareToken: null });
}
