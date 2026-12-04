import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { assignableRoleSchema } from "@/lib/validations/workspace";

type Ctx = { params: Promise<{ workspaceId: string }> };

export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { workspaceId } = await params;
    const requester = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: session.user.id } },
    });
    if (!requester) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (requester.role !== "OWNER" && requester.role !== "ADMIN")
        return Response.json({ error: "Sem permissão" }, { status: 403 });

    const { email, role: requestedRole = "MEMBER" } = await req.json();
    if (!email?.trim()) return Response.json({ error: "E-mail obrigatório" }, { status: 422 });
    const role = assignableRoleSchema.safeParse(requestedRole);
    if (!role.success) return Response.json({ error: "Papel inválido" }, { status: 422 });

    const targetUser = await prisma.user.findUnique({
        where: { email: email.trim().toLowerCase() },
        select: { id: true, name: true, email: true, avatar: true },
    });
    if (!targetUser) return Response.json({ error: "Usuário não encontrado. Peça que ele crie uma conta primeiro." }, { status: 404 });

    const existing = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: targetUser.id } },
    });
    if (existing) return Response.json({ error: "Usuário já é membro" }, { status: 409 });

    const member = await prisma.workspaceMember.create({
        data: { workspaceId, userId: targetUser.id, role: role.data },
        include: { user: { select: { id: true, name: true, email: true, avatar: true } } },
    });

    return Response.json({
        id: member.id,
        role: member.role,
        joinedAt: member.joinedAt.toISOString(),
        user: member.user,
    }, { status: 201 });
}
