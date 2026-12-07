import { appUrl } from "@/lib/app-url";
import { auth } from "@/lib/auth";
import { toMarkdown, type EditorNode } from "@/lib/markdown";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ pageId: string }> };

export async function GET(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;
    const page = await prisma.page.findUnique({
        where: { id: pageId },
        include: {
            workspace: { include: { members: { where: { userId: session.user.id } } } },
            blocks: { where: { type: "TEXT" }, orderBy: { order: "asc" }, take: 1 },
        },
    });
    if (!page || !page.workspace.members[0]) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const markdown = toMarkdown(page.title, page.blocks[0]?.content as EditorNode | null)
        // Fora do sistema, um endereço relativo não abriria.
        .replaceAll("](/api/attachments/", `](${appUrl()}/api/attachments/`);
    return new Response(markdown, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
}
