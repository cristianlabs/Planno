import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { FileText, Star, Clock, Mail } from "lucide-react";
import { InviteAnswer } from "@/components/invites/InviteAnswer";

export const metadata = { title: "Início — Litto Planno" };

export default async function InicioPage() {
  const session = await auth();
  if (!session?.user?.id) return null;

  const memberships = await prisma.workspaceMember.findMany({
    where: { userId: session.user.id },
    select: { workspaceId: true },
  });
  const workspaceIds = memberships.map((m) => m.workspaceId);

  const [recentPages, favoritePages, invites] = await Promise.all([
    prisma.page.findMany({
      where: { workspaceId: { in: workspaceIds }, deleted: false, archived: false },
      orderBy: { updatedAt: "desc" },
      take: 8,
      select: { id: true, title: true, icon: true, updatedAt: true, workspace: { select: { name: true } } },
    }),
    prisma.page.findMany({
      where: { workspaceId: { in: workspaceIds }, favorites: { some: { userId: session.user.id } }, deleted: false, archived: false },
      orderBy: { updatedAt: "desc" },
      take: 6,
      select: { id: true, title: true, icon: true, updatedAt: true, workspace: { select: { name: true } } },
    }),
    // Convites para o e-mail desta conta, esperando resposta.
    session.user.email
      ? prisma.invite.findMany({
          where: { email: session.user.email.toLowerCase(), expiresAt: { gt: new Date() } },
          select: { id: true, workspace: { select: { name: true } } },
        })
      : [],
  ]);

  // A hora do Brasil: o servidor da Vercel roda em UTC, três horas à frente.
  const hour = Number(
    new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date())
  );
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const firstName = session.user.name?.split(" ")[0] ?? "você";

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-8 py-8 sm:py-12">
      <h1 className="mb-8 text-3xl font-bold text-neutral-900 dark:text-neutral-100">
        {greeting}, {firstName} 👋
      </h1>

      {workspaceIds.length === 0 && (
        <p className="mb-10 rounded-lg border border-neutral-200 px-4 py-3 text-sm text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
          Você não participa de nenhum workspace. Para começar, crie um no menu do alto da barra lateral{invites.length > 0 && " ou aceite um convite"}.
        </p>
      )}

      {invites.length > 0 && (
        <section className="mb-10">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-neutral-500 uppercase tracking-wide">
            <Mail className="h-4 w-4" />
            Convites
          </div>
          <div className="flex flex-col gap-2">
            {invites.map((invite) => (
              <div
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm dark:border-blue-900 dark:bg-blue-950"
              >
                <span>
                  Você foi convidado para o workspace <strong>{invite.workspace.name}</strong>.
                </span>
                <InviteAnswer inviteId={invite.id} compact />
              </div>
            ))}
          </div>
        </section>
      )}

      {favoritePages.length > 0 && (
        <section className="mb-10">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-neutral-500 uppercase tracking-wide">
            <Star className="h-4 w-4" />
            Favoritos
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {favoritePages.map((page) => (
              <Link
                key={page.id}
                href={`/paginas/${page.id}`}
                className="flex items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2.5 text-sm transition-colors hover:border-blue-300 hover:bg-blue-50 dark:border-neutral-800 dark:hover:border-blue-700 dark:hover:bg-blue-950"
              >
                {page.icon ? (
                  <span className="text-base">{page.icon}</span>
                ) : (
                  <FileText className="h-4 w-4 shrink-0 text-neutral-400" />
                )}
                <span className="truncate text-neutral-800 dark:text-neutral-200">
                  {page.title || "Sem título"}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-neutral-500 uppercase tracking-wide">
          <Clock className="h-4 w-4" />
          Recentes
        </div>
        {recentPages.length === 0 ? (
          <p className="text-sm text-neutral-400">Nenhuma página ainda. Crie uma em Páginas, no menu.</p>
        ) : (
          <div className="flex flex-col gap-1">
            {recentPages.map((page) => (
              <Link
                key={page.id}
                href={`/paginas/${page.id}`}
                className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                {page.icon ? (
                  <span className="text-base leading-none">{page.icon}</span>
                ) : (
                  <FileText className="h-4 w-4 shrink-0 text-neutral-400" />
                )}
                <span className="flex-1 truncate text-neutral-800 dark:text-neutral-200">
                  {page.title || "Sem título"}
                </span>
                <span className="shrink-0 text-xs text-neutral-400">
                  {page.workspace.name}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
