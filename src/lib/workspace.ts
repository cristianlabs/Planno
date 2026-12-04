import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { WORKSPACE_COOKIE } from "@/lib/workspace-cookie";

/** Workspace em uso. Se a pessoa não participa do que está no cookie, vale o mais antigo dela. */
export async function getCurrentWorkspaceId(userId: string) {
    const saved = (await cookies()).get(WORKSPACE_COOKIE)?.value;
    const memberships = await prisma.workspaceMember.findMany({
        where: { userId },
        select: { workspaceId: true },
        orderBy: { joinedAt: "asc" },
    });
    return (memberships.find((m) => m.workspaceId === saved) ?? memberships[0])?.workspaceId ?? null;
}
