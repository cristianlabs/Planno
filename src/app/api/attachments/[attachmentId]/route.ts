import { auth } from "@/lib/auth";
import { boardChanged } from "@/lib/board";
import { clip, recordActivity } from "@/lib/card-history";
import { isImage } from "@/lib/attachments";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ attachmentId: string }> };

export async function GET(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { attachmentId } = await params;
    const file = await prisma.attachment.findFirst({
        where: { id: attachmentId, workspace: { members: { some: { userId: session.user.id } } } },
    });
    if (!file) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const image = isImage(file.mimeType);
    const name = encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    return new Response(file.data, {
        headers: {
            "Content-Type": image ? file.mimeType : "application/octet-stream",
            "Content-Disposition": `${image ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=3600",
        },
    });
}

/** Só anexos de cards: um arquivo do texto pode estar em mais de uma página. */
export async function DELETE(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { attachmentId } = await params;
    const file = await prisma.attachment.findFirst({
        where: { id: attachmentId, row: { deletedAt: null } },
        select: { name: true, rowId: true, row: { select: { databaseId: true } }, workspace: { select: { members: { where: { userId: session.user.id } } } } },
    });
    const member = file?.workspace.members[0];
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    await prisma.$transaction(async (tx) => {
        const { count } = await tx.attachment.deleteMany({ where: { id: attachmentId } });
        if (count === 0 || !file.rowId || !file.row) return;
        await recordActivity(tx, file.rowId, session.user.id, "ATTACHMENT_REMOVED", { name: clip(file.name) });
        await boardChanged(tx, file.row.databaseId);
    });
    return Response.json({ ok: true });
}
