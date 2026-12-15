import { isImage } from "@/lib/attachments";
import type { EditorNode } from "@/lib/markdown";
import { prisma } from "@/lib/prisma";
import { publicContent } from "@/lib/share";

type Ctx = { params: Promise<{ token: string; attachmentId: string }> };

/** Arquivo do texto de uma página publicada. Só os que aparecem no texto dela; anexos de cards, não. */
export async function GET(_req: Request, { params }: Ctx) {
    const { token, attachmentId } = await params;
    const page = await prisma.page.findFirst({
        where: { shareToken: token, deleted: false },
        select: { workspaceId: true, blocks: { where: { type: "TEXT" }, orderBy: { order: "asc" }, take: 1, select: { content: true } } },
    });
    const listed = page && publicContent((page.blocks[0]?.content as unknown as EditorNode | undefined) ?? null, token).attachments.has(attachmentId);
    const file = listed
        ? await prisma.attachment.findFirst({ where: { id: attachmentId, workspaceId: page.workspaceId, rowId: null } })
        : null;
    if (!file) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const image = isImage(file.mimeType);
    const name = encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    return new Response(file.data, {
        headers: {
            "Content-Type": image ? file.mimeType : "application/octet-stream",
            "Content-Disposition": `${image ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
            "X-Content-Type-Options": "nosniff",
            // O link pode ser desligado: o navegador não guarda o arquivo por muito tempo.
            "Cache-Control": "private, max-age=300",
        },
    });
}
