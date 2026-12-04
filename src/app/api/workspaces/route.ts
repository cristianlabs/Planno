import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
    const session = await auth();
    if (!session?.user?.id) {
        return Response.json({ error: "Não autorizado" }, { status: 401 });
    }

    const memberships = await prisma.workspaceMember.findMany({
        where: { userId: session.user.id },
        include: {
            workspace: {
                include: {
                    _count: { select: { pages: true, members: true } },
                },
            },
        },
        orderBy: { joinedAt: "asc" },
    });

    const workspaces = memberships.map((m) => ({
        ...m.workspace,
        role: m.role,
    }));

    return Response.json(workspaces);
}

export async function POST(req: Request) {
    const session = await auth();
    if (!session?.user?.id) {
        return Response.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { name, icon } = await req.json();
    if (!name?.trim()) {
        return Response.json({ error: "Nome obrigatório" }, { status: 422 });
    }

    const workspace = await prisma.workspace.create({
        data: {
            name: name.trim(),
            icon,
            ownerId: session.user.id,
            members: {
                create: { userId: session.user.id, role: "OWNER" },
            },
        },
    });

    return Response.json(workspace, { status: 201 });
}
