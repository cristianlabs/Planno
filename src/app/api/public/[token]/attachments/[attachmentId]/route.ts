import { fileResponse } from "@/lib/attachment-files";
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
        ? await prisma.attachment.findFirst({ where: { id: attachmentId, workspaceId: page.workspaceId, rowId: null }, include: { file: true } })
        : null;
    if (!file) return Response.json({ error: "Não encontrado" }, { status: 404 });

    // O link pode ser desligado: o navegador não guarda o arquivo por muito tempo.
    return fileResponse(file, "private, max-age=300");
}
