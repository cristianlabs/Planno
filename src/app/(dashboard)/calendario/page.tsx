import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { CalendarView } from "@/components/calendar/CalendarView";

export default async function CalendarioPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const membership = await prisma.workspaceMember.findFirst({
    where: { userId: session.user.id },
    include: { workspace: true },
    orderBy: { joinedAt: "asc" },
  });

  if (!membership) redirect("/inicio");

  const canEdit = membership.role !== "GUEST";

  return (
    <div className="mx-auto max-w-5xl px-8 pb-24 pt-16">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-neutral-900 dark:text-neutral-100">Calendário</h1>
        <p className="mt-1 text-sm text-neutral-500">Todos os eventos do workspace &ldquo;{membership.workspace.name}&rdquo;</p>
      </div>
      <CalendarView
        workspaceId={membership.workspaceId}
        currentUserId={session.user.id}
        canEdit={canEdit}
      />
    </div>
  );
}
