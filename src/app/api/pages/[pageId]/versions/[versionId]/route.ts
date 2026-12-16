import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { recordVersion, versionsAccess } from "@/lib/page-versions";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ pageId: string; versionId: string }> };

const notFound = () => Response.json({ error: "Não encontrado" }, { status: 404 });

/** O texto de uma versão, para ver antes de restaurar. */
export async function GET(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId, versionId } = await params;
    const denied = await versionsAccess(prisma, pageId, session.user.id);
    if (denied) return denied;

    const version = await prisma.pageVersion.findFirst({ where: { id: versionId, pageId }, select: { content: true } });
    return version ? Response.json(version) : notFound();
}

/** Volta o texto da página para esta versão. O texto de agora continua no histórico. */
export async function POST(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });
    const userId = session.user.id;

    const { pageId, versionId } = await params;
    const denied = await versionsAccess(prisma, pageId, userId);
    if (denied) return denied;

    const restored = await prisma.$transaction(async (tx) => {
        // A mesma trava do salvamento, para não cruzar com alguém digitando.
        await tx.$queryRaw`SELECT id FROM pages WHERE id = ${pageId} FOR UPDATE`;
        const version = await tx.pageVersion.findFirst({ where: { id: versionId, pageId } });
        if (!version) return false;
        const content = version.content as Prisma.InputJsonObject;
        const existing = await tx.block.findFirst({ where: { pageId, type: "TEXT" }, orderBy: { order: "asc" } });
        // Um editorId novo: quem está com a página aberta recebe o aviso de que ela mudou, em vez de
        // gravar o texto antigo por cima.
        const editorId = randomUUID();
        if (existing) await tx.block.update({ where: { id: existing.id }, data: { content, editorId } });
        else await tx.block.create({ data: { pageId, type: "TEXT", order: 0, content, editorId } });
        await recordVersion(tx, pageId, userId, existing, content, { restoredFrom: version.savedAt });
        return true;
    });
    return restored ? Response.json({ ok: true }) : notFound();
}
