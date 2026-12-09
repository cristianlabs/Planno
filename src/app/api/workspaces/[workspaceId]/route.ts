import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { updateWorkspaceSchema } from "@/lib/validations/workspace";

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

    const body = await readBody(req, updateWorkspaceSchema);
    if (body.error) return body.error;
    // O dia do resumo por e-mail é decisão só do proprietário.
    if (body.data.digestDay !== undefined && member.role !== "OWNER")
        return Response.json({ error: "Só o proprietário escolhe o dia do resumo" }, { status: 403 });

    const workspace = await prisma.workspace.update({ where: { id: workspaceId }, data: body.data });
    return Response.json(workspace);
}
