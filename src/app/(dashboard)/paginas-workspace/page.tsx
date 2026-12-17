import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId } from "@/lib/workspace";
import { redirect } from "next/navigation";
import { PaginasAreaClient } from "@/components/paginas/PaginasAreaClient";

export const metadata = { title: "Páginas — Litto Planno" };

export default async function PaginasWorkspacePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const workspaceId = await getCurrentWorkspaceId(session.user.id);
  if (!workspaceId) redirect("/inicio");

  const favorites = { where: { userId: session.user.id } };

  // Workspace pages (with parent = null → root pages)
  const workspacePages = await prisma.page.findMany({
    where: { workspaceId, deleted: false, archived: false, parentId: null },
    orderBy: { updatedAt: "desc" },
    include: { favorites, _count: { select: { children: true } } },
  });

  // "Unitárias" = pages created by this user across all workspaces, no parent
  const myPages = await prisma.page.findMany({
    // Só de workspaces em que a pessoa ainda está: de quem saiu, nem o título aparece.
    where: {
      createdById: session.user.id, deleted: false, archived: false, parentId: null,
      workspace: { members: { some: { userId: session.user.id } } },
    },
    orderBy: { updatedAt: "desc" },
    include: {
      favorites,
      workspace: { select: { id: true, name: true, icon: true } },
      _count: { select: { children: true } },
    },
  });

  const archivedPages = await prisma.page.findMany({
    where: { workspaceId, deleted: false, archived: true },
    orderBy: { updatedAt: "desc" },
    include: { favorites, _count: { select: { children: true } } },
  });

  // Convidado não cria quadros, então não vê os modelos.
  const templates = await prisma.boardTemplate.findMany({
    where: { workspaceId, workspace: { members: { some: { userId: session.user.id, role: { not: "GUEST" } } } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, icon: true, cardCount: true },
  });

  return (
    <PaginasAreaClient
      templates={templates}
      currentWorkspaceId={workspaceId}
      workspacePages={workspacePages.map((p) => ({
        id: p.id, title: p.title, icon: p.icon, favorite: p.favorites.length > 0,
        isDatabase: p.isDatabase, updatedAt: p.updatedAt.toISOString(),
        childCount: p._count.children,
      }))}
      archivedPages={archivedPages.map((p) => ({
        id: p.id, title: p.title, icon: p.icon, favorite: p.favorites.length > 0,
        isDatabase: p.isDatabase, updatedAt: p.updatedAt.toISOString(),
        childCount: p._count.children,
      }))}
      myPages={myPages.map((p) => ({
        id: p.id, title: p.title, icon: p.icon, favorite: p.favorites.length > 0,
        isDatabase: p.isDatabase, updatedAt: p.updatedAt.toISOString(),
        childCount: p._count.children,
        workspace: p.workspace,
      }))}
      userId={session.user.id}
    />
  );
}
