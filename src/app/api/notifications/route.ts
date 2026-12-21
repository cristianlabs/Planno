import { after } from "next/server";
import { z } from "zod";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { reportError } from "@/lib/error-alerts";
import { notificationsState } from "@/lib/live";
import { prisma } from "@/lib/prisma";
import { pushLater } from "@/lib/push";
import { remindersFor } from "@/lib/reminders";

/** O sino continua funcionando, mas a falha vai para o log e para o aviso de erros. */
const failed = (where: string) => (error: unknown) => {
  console.error(`Falha ao ${where}:`, error);
  after(() => reportError(error, { where }));
};

/** Quantos avisos o sino mostra. */
const MAX_SHOWN = 30;

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

  // Se os avisos de prazo falharem, o sino continua mostrando os outros.
  const created = await remindersFor(session.user.id).catch((e) => {
    failed("criar avisos de prazo e lembretes")(e);
    return null;
  });
  if (created) {
    if ("error" in created.due) failed("criar avisos de prazo")(created.due.error);
    else pushLater(created.due);
    if ("error" in created.events) failed("criar lembretes de evento")(created.events.error);
    else pushLater(created.events);
  }

  // A versão vem antes da lista: um aviso que chegue no meio faz a próxima pergunta ao vivo buscar de novo.
  const { version } = await notificationsState(session.user.id);
  const notifications = await prisma.notification.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
    take: MAX_SHOWN * 2,
  });

  // Avisos de cards na lixeira ficam escondidos, e voltam se o card for restaurado.
  const rowIdOf = (data: unknown) => (data as { rowId?: string | null } | null)?.rowId ?? null;
  const rowIds = notifications.map((n) => rowIdOf(n.data)).filter((id) => id !== null);
  const trashed = new Set(
    rowIds.length === 0
      ? []
      : (await prisma.databaseRow.findMany({ where: { id: { in: rowIds }, deletedAt: { not: null } }, select: { id: true } })).map((r) => r.id)
  );

  return Response.json(notifications.filter((n) => !trashed.has(rowIdOf(n.data) ?? "")).slice(0, MAX_SHOWN), {
    headers: { "X-Notifications-Version": version },
  });
}

export async function PATCH(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

  const body = await readBody(req, z.object({ ids: z.array(z.string()).max(100).optional() }));
  if (body.error) return body.error;
  const { ids } = body.data;

  if (ids && ids.length > 0) {
    await prisma.notification.updateMany({
      where: { id: { in: ids }, userId: session.user.id },
      data: { read: true },
    });
  } else {
    await prisma.notification.updateMany({
      where: { userId: session.user.id, read: false },
      data: { read: true },
    });
  }

  return Response.json({ ok: true });
}
