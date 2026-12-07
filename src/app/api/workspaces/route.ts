import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createWorkspaceSchema } from "@/lib/validations/workspace";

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

    const body = await readBody(req, createWorkspaceSchema);
    if (body.error) return body.error;
    const { name, icon } = body.data;

    const workspace = await prisma.workspace.create({
        data: {
            name,
            icon,
            ownerId: session.user.id,
            members: {
                create: { userId: session.user.id, role: "OWNER" },
            },
        },
    });

    return Response.json(workspace, { status: 201 });
}
