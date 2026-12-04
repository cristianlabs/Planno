import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim();
    if (!q || q.length < 2) return Response.json([]);

    // Get all workspaces the user belongs to
    const memberships = await prisma.workspaceMember.findMany({
        where: { userId: session.user.id },
        select: { workspaceId: true },
    });
    const workspaceIds = memberships.map((m) => m.workspaceId);

    const pages = await prisma.page.findMany({
        where: {
            workspaceId: { in: workspaceIds },
            deleted: false,
            archived: false,
            title: { contains: q, mode: "insensitive" },
        },
        select: { id: true, title: true, icon: true, workspaceId: true, updatedAt: true },
        orderBy: { updatedAt: "desc" },
        take: 20,
    });

    return Response.json(pages);
}
