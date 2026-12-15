import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { eventInclude, linkablePage, serializeEvent } from "@/lib/calendar";
import { clearEventReminders } from "@/lib/event-reminders";
import { prisma } from "@/lib/prisma";
import { updateEventSchema } from "@/lib/validations/calendar";

export async function PATCH(
    req: Request,
    { params }: { params: Promise<{ eventId: string }> }
) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { eventId } = await params;

    const event = await prisma.calendarEvent.findUnique({
        where: { id: eventId },
        include: { workspace: { include: { members: { where: { userId: session.user.id } } } } },
    });
    if (!event || !event.workspace.members[0]) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const member = event.workspace.members[0];
    const canEdit = event.createdById === session.user.id || ["OWNER", "ADMIN"].includes(member.role);
    if (!canEdit) return Response.json({ error: "Sem permissão" }, { status: 403 });

    const body = await readBody(req, updateEventSchema);
    if (body.error) return body.error;
    const { endAt, pageId, ...data } = body.data;
    if (pageId && !(await linkablePage(pageId, event.workspaceId))) {
        return Response.json({ error: "Página não encontrada" }, { status: 404 });
    }

    const updated = await prisma.calendarEvent.update({
        where: { id: eventId },
        data: { ...data, ...(endAt !== undefined && { endAt }), ...(pageId !== undefined && { pageId }) },
        include: eventInclude,
    });

    // Mudou o horário ou o lembrete: o aviso antigo diria a hora errada, ou nem deveria existir.
    const remindChanged =
        updated.startAt.getTime() !== event.startAt.getTime() ||
        updated.remindMinutes !== event.remindMinutes ||
        updated.remindEveryone !== event.remindEveryone;
    if (remindChanged) await clearEventReminders(eventId);

    return Response.json(serializeEvent(updated));
}

export async function DELETE(
    _req: Request,
    { params }: { params: Promise<{ eventId: string }> }
) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { eventId } = await params;

    const event = await prisma.calendarEvent.findUnique({
        where: { id: eventId },
        include: { workspace: { include: { members: { where: { userId: session.user.id } } } } },
    });
    if (!event || !event.workspace.members[0]) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const member = event.workspace.members[0];
    const canDelete = event.createdById === session.user.id || ["OWNER", "ADMIN"].includes(member.role);
    if (!canDelete) return Response.json({ error: "Sem permissão" }, { status: 403 });

    await prisma.$transaction([prisma.calendarEvent.delete({ where: { id: eventId } }), clearEventReminders(eventId)]);
    return Response.json({ ok: true });
}
