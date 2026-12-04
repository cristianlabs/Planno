import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ workspaceId: string }> };

async function getAdminMember(workspaceId: string, userId: string) {
    return prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
    });
}

export async function PATCH(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { workspaceId } = await params;
    const member = await getAdminMember(workspaceId, session.user.id);
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role !== "OWNER" && member.role !== "ADMIN")
        return Response.json({ error: "Sem permissão" }, { status: 403 });

    const { name, icon } = await req.json().catch(() => ({}));
    const data: Record<string, unknown> = {};
    if (name?.trim()) data.name = name.trim();
    if (icon !== undefined) data.icon = icon;

    const workspace = await prisma.workspace.update({ where: { id: workspaceId }, data });
    return Response.json(workspace);
}
