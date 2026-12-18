import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId } from "@/lib/workspace";
import { redirect } from "next/navigation";
import { ConfiguracoesClient } from "./ConfiguracoesClient";

export const metadata = { title: "Configurações — Litto Planno" };

export default async function ConfiguracoesPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const onWorkspace = (await searchParams).aba === "workspace";
  const workspaceId = await getCurrentWorkspaceId(session.user.id);
  if (!workspaceId) redirect("/inicio");

  const [user, membership] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, name: true, email: true, avatar: true, createdAt: true },
    }),
    prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: session.user.id } },
      include: {
        workspace: {
          include: {
            members: {
              include: { user: { select: { id: true, name: true, email: true, avatar: true, weeklyDigest: true } } },
              orderBy: { joinedAt: "asc" },
            },
          },
        },
      },
    }),
  ]);

  if (!user || !membership) redirect("/inicio");

  const canManage = membership.role === "OWNER" || membership.role === "ADMIN";
  const invites = canManage
    ? await prisma.invite.findMany({
        where: { workspaceId, expiresAt: { gt: new Date() } },
        select: { id: true, email: true, role: true },
        orderBy: { email: "asc" },
      })
    : [];

  return (
    <ConfiguracoesClient
      key={`${workspaceId}-${onWorkspace}`}
      initialTab={onWorkspace ? "workspace" : "perfil"}
      user={{ id: user.id, name: user.name, email: user.email, avatar: user.avatar }}
      workspace={{
        id: membership.workspace.id,
        name: membership.workspace.name,
        icon: membership.workspace.icon,
        myRole: membership.role,
        digestDay: membership.workspace.digestDay,
        deleteAt: membership.workspace.deleteAt?.toISOString() ?? null,
      }}
      invites={invites}
      members={membership.workspace.members.map((m) => ({
        id: m.id,
        role: m.role,
        joinedAt: m.joinedAt.toISOString(),
        // Quem recebe o resumo, e quem o desligou no Perfil, só aparece para o proprietário, que é quem escolhe.
        ...(membership.role === "OWNER" && { receivesDigest: m.receivesDigest }),
        user: {
          id: m.user.id,
          name: m.user.name,
          email: m.user.email,
          avatar: m.user.avatar,
          ...(membership.role === "OWNER" && { weeklyDigest: m.user.weeklyDigest }),
        },
      }))}
    />
  );
}
