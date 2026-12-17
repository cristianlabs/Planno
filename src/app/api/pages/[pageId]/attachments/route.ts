import { auth } from "@/lib/auth";
import { boardChanged } from "@/lib/board";
import { clip, recordActivity } from "@/lib/card-history";
import { saveFile } from "@/lib/attachment-files";
import { FILE_TOO_LARGE, MAX_FILE_SIZE } from "@/lib/attachments";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ pageId: string }> };

const select = { id: true, name: true, mimeType: true, size: true };

async function getPage(pageId: string, userId: string) {
    const page = await prisma.page.findUnique({
        where: { id: pageId },
        include: { workspace: { include: { members: { where: { userId } } } } },
    });
    return { page, member: page?.workspace.members[0] ?? null };
}

/** Anexos de um card da página (`?rowId=`). */
export async function GET(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;
    const { page, member } = await getPage(pageId, session.user.id);
    if (!page || !member) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const rowId = new URL(req.url).searchParams.get("rowId") ?? "";
    const attachments = await prisma.attachment.findMany({
        where: { rowId, row: { deletedAt: null, database: { pageId } } },
        select,
        orderBy: { createdAt: "asc" },
    });
    return Response.json(attachments);
}

export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;
    const { page, member } = await getPage(pageId, session.user.id);
    if (!page || !member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    // Um pouco de folga para o que o formulário acrescenta ao arquivo.
    if (Number(req.headers.get("content-length")) > MAX_FILE_SIZE + 64 * 1024)
        return Response.json({ error: FILE_TOO_LARGE }, { status: 413 });

    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || file.size === 0) return Response.json({ error: "Arquivo vazio ou inválido" }, { status: 422 });
    if (file.size > MAX_FILE_SIZE) return Response.json({ error: FILE_TOO_LARGE }, { status: 413 });

    const rowId = form?.get("rowId")?.toString() || null;
    const row = rowId
        ? await prisma.databaseRow.findFirst({ where: { id: rowId, deletedAt: null, database: { pageId } }, select: { databaseId: true } })
        : null;
    if (rowId && !row)
        return Response.json({ error: "Card não encontrado" }, { status: 404 });

    const saved = await saveFile(new Uint8Array(await file.arrayBuffer()));
    const attachment = await prisma.$transaction(async (tx) => {
        const created = await tx.attachment.create({
            data: {
                name: file.name.slice(0, 255) || "arquivo",
                mimeType: file.type || "application/octet-stream",
                size: file.size,
                ...saved,
                workspaceId: page.workspaceId,
                rowId,
            },
            select,
        });
        if (rowId && row) {
            await recordActivity(tx, rowId, session.user.id, "ATTACHMENT_ADDED", { name: clip(created.name) });
            await boardChanged(tx, row.databaseId);
        }
        return created;
    });
    return Response.json(attachment, { status: 201 });
}
