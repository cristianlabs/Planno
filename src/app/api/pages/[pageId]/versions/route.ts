import { auth } from "@/lib/auth";
import { versionsAccess } from "@/lib/page-versions";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ pageId: string }> };

/** Versões do texto da página, da mais recente (a atual) à mais antiga, sem o conteúdo. */
export async function GET(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;
    const denied = await versionsAccess(prisma, pageId, session.user.id);
    if (denied) return denied;

    const versions = await prisma.pageVersion.findMany({
        where: { pageId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, savedAt: true, restoredFrom: true, author: { select: { name: true } } },
    });
    return Response.json(versions);
}
