import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notFound, redirect } from "next/navigation";
import { FreshPage } from "@/components/pages/FreshPage";
import { PageEditor } from "@/components/pages/PageEditor";
import type { DatabaseData } from "@/types/database";
import { boardForPage } from "@/lib/database-query";

export default async function PagePage({
  params,
  searchParams,
}: {
  params: Promise<{ pageId: string }>;
  searchParams: Promise<{ card?: string | string[] }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { pageId } = await params;

  const page = await prisma.page.findUnique({
    where: { id: pageId },
    include: {
      workspace: { include: { members: { where: { userId: session.user.id } } } },
      database: { select: { id: true } },
      favorites: { where: { userId: session.user.id } },
      blocks: { where: { type: "TEXT" }, orderBy: { order: "asc" }, take: 1 },
      _count: { select: { calendarEvents: true } },
    },
  });

  if (!page || !page.workspace.members[0]) notFound();

  const member = page.workspace.members[0];
  const { card } = await searchParams;
  const database = page.database ? await boardForPage(page.database.id, typeof card === "string" ? card : null) : null;
  const canEdit = member.role !== "GUEST";

  // Load all workspace members for @mention autocomplete
  const allMembers = await prisma.workspaceMember.findMany({
    where: { workspaceId: page.workspaceId },
    include: { user: { select: { id: true, name: true, avatarColor: true } } },
  });

  const renderId = crypto.randomUUID();

  return (
    <FreshPage key={renderId} renderId={renderId}>
      <PageEditor
        page={{
          id: page.id,
          title: page.title,
          icon: page.icon,
          cover: page.cover,
          favorite: page.favorites.length > 0,
          archived: page.archived,
          isDatabase: page.isDatabase,
          shareToken: page.shareToken,
          eventCount: page._count.calendarEvents,
        }}
        canEdit={canEdit}
        role={member.role}
        initialContent={(page.blocks[0]?.content as object) ?? null}
        contentVersion={page.blocks[0]?.updatedAt.toISOString() ?? null}
        editorId={renderId}
        database={database as DatabaseData | null}
        currentUserId={session.user.id}
        workspaceId={page.workspaceId}
        workspaceMembers={allMembers.map((m) => ({ user: m.user }))}
      />
    </FreshPage>
  );
}
