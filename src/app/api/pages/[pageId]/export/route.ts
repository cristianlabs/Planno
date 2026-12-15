import { appUrl } from "@/lib/app-url";
import { auth } from "@/lib/auth";
import { fileName } from "@/lib/export";
import { loadExportPage } from "@/lib/export-page";
import { toMarkdown } from "@/lib/markdown";

type Ctx = { params: Promise<{ pageId: string }> };

export async function GET(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;
    const page = await loadExportPage(pageId, session.user.id);
    if (!page) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const markdown = toMarkdown(page.title, page.doc, page.cards ?? undefined)
        // Fora do sistema, um endereço relativo não abriria.
        .replaceAll("](/api/attachments/", `](${appUrl()}/api/attachments/`);
    const name = fileName(page.title, "md");
    return new Response(markdown, {
        headers: {
            "Content-Type": "text/markdown; charset=utf-8",
            "Content-Disposition": `attachment; filename="pagina.md"; filename*=UTF-8''${encodeURIComponent(name)}`,
        },
    });
}
