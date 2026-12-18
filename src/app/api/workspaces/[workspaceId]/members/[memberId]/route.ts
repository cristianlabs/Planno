import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { updateMemberSchema } from "@/lib/validations/workspace";

type Ctx = { params: Promise<{ workspaceId: string; memberId: string }> };

async function getRequester(workspaceId: string, userId: string) {
    return prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
    });
}

export async function PATCH(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { workspaceId, memberId } = await params;
    const requester = await getRequester(workspaceId, session.user.id);
    if (!requester || (requester.role !== "OWNER" && requester.role !== "ADMIN"))
        return Response.json({ error: "Sem permissão" }, { status: 403 });

    const body = await readBody(req, updateMemberSchema);
    if (body.error) return body.error;
    const { role, receivesDigest } = body.data;
    // Quem recebe o resumo por e-mail é decisão só do proprietário.
    if (receivesDigest !== undefined && requester.role !== "OWNER")
        return Response.json({ error: "Só o proprietário escolhe quem recebe o resumo" }, { status: 403 });

    const target = await prisma.workspaceMember.findUnique({ where: { id: memberId, workspaceId } });
    if (!target) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (role !== undefined && target.role === "OWNER")
        return Response.json({ error: "Não é possível alterar o proprietário" }, { status: 400 });

    const updated = await prisma.workspaceMember.update({ where: { id: memberId }, data: { role, receivesDigest } });
    return Response.json(updated);
}

export async function DELETE(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { workspaceId, memberId } = await params;
    const requester = await getRequester(workspaceId, session.user.id);
    if (!requester || (requester.role !== "OWNER" && requester.role !== "ADMIN"))
        return Response.json({ error: "Sem permissão" }, { status: 403 });

    const target = await prisma.workspaceMember.findUnique({ where: { id: memberId, workspaceId } });
    if (!target) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (target.role === "OWNER") return Response.json({ error: "Não é possível remover o proprietário" }, { status: 400 });

    // Confere o papel de novo ao apagar: a pessoa pode ter recebido o workspace agora mesmo.
    await prisma.workspaceMember.deleteMany({ where: { id: memberId, role: { not: "OWNER" } } });
    return Response.json({ ok: true });
}
