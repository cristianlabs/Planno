import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { PerfilClient } from "@/components/perfil/PerfilClient";

export const metadata = { title: "Meu Perfil — Litto Planno" };

export default async function PerfilPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, email: true, avatar: true, avatarColor: true, bio: true, weeklyDigest: true, createdAt: true, twoFactor: { select: { confirmedAt: true, recoveryCodes: true } } },
  });
  if (!user) redirect("/login");
  // Os códigos, mesmo em hash, não vão para o navegador: só a quantidade.
  const { twoFactor, ...profile } = user;

  const workspaces = await prisma.workspaceMember.findMany({
    where: { userId: session.user.id },
    include: { workspace: { select: { id: true, name: true, icon: true, _count: { select: { members: true } } } } },
    orderBy: { joinedAt: "asc" },
  });

  const pageCount = await prisma.page.count({
    // Só de workspaces em que a pessoa ainda está.
    where: { createdById: session.user.id, deleted: false, workspace: { members: { some: { userId: session.user.id } } } },
  });

  return (
    <PerfilClient
      user={profile}
      twoFactor={{ enabled: !!twoFactor?.confirmedAt, recoveryLeft: twoFactor?.recoveryCodes.length ?? 0 }}
      workspaces={workspaces.map(({ role, workspace: { _count, ...workspace } }) => ({ ...workspace, role, memberCount: _count.members }))}
      pageCount={pageCount}
    />
  );
}
