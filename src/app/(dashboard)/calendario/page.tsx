import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId } from "@/lib/workspace";
import { redirect } from "next/navigation";
import { CalendarView } from "@/components/calendar/CalendarView";

/** `?mes=2026-12&evento=…` abre o mês e o evento, vindos do lembrete no sino. */
export default async function CalendarioPage({ searchParams }: { searchParams: Promise<{ mes?: string; evento?: string; inicio?: string }> }) {
  const { mes, evento, inicio } = await searchParams;
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const workspaceId = await getCurrentWorkspaceId(session.user.id);
  if (!workspaceId) redirect("/inicio");

  const membership = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: session.user.id } },
    include: { workspace: true },
  });

  if (!membership) redirect("/inicio");

  const canEdit = membership.role !== "GUEST";

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-8 pb-24 pt-8 sm:pt-16">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-neutral-900 dark:text-neutral-100">Calendário</h1>
        <p className="mt-1 text-sm text-neutral-500">Todos os eventos do workspace &ldquo;{membership.workspace.name}&rdquo;</p>
      </div>
      <CalendarView
        workspaceId={membership.workspaceId}
        currentUserId={session.user.id}
        canEdit={canEdit}
        canModerate={membership.role === "OWNER" || membership.role === "ADMIN"}
        initialMonth={mes}
        openEventId={evento}
        openEventStart={inicio}
        key={`${mes}-${evento}-${inicio}`}
      />
    </div>
  );
}
