import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ workspaceId: string; inviteId: string }> };

export async function DELETE(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { workspaceId, inviteId } = await params;
    const requester = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: session.user.id } },
    });
    if (!requester) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (requester.role !== "OWNER" && requester.role !== "ADMIN")
        return Response.json({ error: "Sem permissão" }, { status: 403 });

    await prisma.invite.deleteMany({ where: { id: inviteId, workspaceId } });
    return Response.json({ ok: true });
}
