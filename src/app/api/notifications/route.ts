import { z } from "zod";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { createDueReminders } from "@/lib/due-reminders";
import { createEventReminders } from "@/lib/event-reminders";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

  // Se os avisos de prazo falharem, o sino continua mostrando os outros.
  await Promise.all([
    createDueReminders(session.user.id).catch((e) => console.error("Falha ao criar avisos de prazo:", e)),
    createEventReminders(session.user.id).catch((e) => console.error("Falha ao criar lembretes de evento:", e)),
  ]);

  const notifications = await prisma.notification.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
    take: 30,
  });

  return Response.json(notifications);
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
