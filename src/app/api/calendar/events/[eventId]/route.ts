import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { eventInclude, linkablePage, serializeEvent } from "@/lib/calendar";
import { clearEventReminders } from "@/lib/event-reminders";
import { prisma } from "@/lib/prisma";
import { recheckReminders } from "@/lib/reminders";
import { isOccurrence } from "@/lib/recurrence";
import { REPEAT_ENDS_BEFORE_START, updateEventSchema } from "@/lib/validations/calendar";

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
    const { endAt, pageId, skipOccurrence, ...data } = body.data;
    if (pageId && !(await linkablePage(pageId, event.workspaceId))) {
        return Response.json({ error: "Página não encontrada" }, { status: 404 });
    }

    // "Excluir só este dia": a repetição some, e o lembrete dela também.
    if (skipOccurrence) {
        if (!event.repeat || !isOccurrence(event, skipOccurrence)) {
            return Response.json({ error: "Esse dia não é uma repetição do evento" }, { status: 404 });
        }
        const updated = await prisma.calendarEvent.update({
            where: { id: eventId },
            data: { skipDates: { push: skipOccurrence } },
            include: eventInclude,
        });
        await clearEventReminders(eventId, skipOccurrence);
        return Response.json(serializeEvent(updated));
    }

    const startAt = data.startAt ?? event.startAt;
    const repeat = data.repeat === undefined ? event.repeat : data.repeat;
    const repeatUntil = data.repeatUntil === undefined ? event.repeatUntil : data.repeatUntil;
    if (repeat && repeatUntil && repeatUntil < startAt) return Response.json({ error: REPEAT_ENDS_BEFORE_START }, { status: 422 });

    // O evento mudou de horário: os dias excluídos andam junto, para continuarem os mesmos.
    const shift = startAt.getTime() - event.startAt.getTime();
    const skipDates = shift && event.skipDates.length ? event.skipDates.map((d) => new Date(d.getTime() + shift)) : undefined;

    const updated = await prisma.calendarEvent.update({
        where: { id: eventId },
        data: {
            ...data,
            ...(endAt !== undefined && { endAt }),
            ...(pageId !== undefined && { pageId }),
            ...(!repeat && { repeatUntil: null, skipDates: [] }),
            ...(repeat && skipDates && { skipDates }),
        },
        include: eventInclude,
    });

    // Mudou o horário ou o lembrete: o aviso antigo diria a hora errada, ou nem deveria existir.
    const remindChanged =
        updated.startAt.getTime() !== event.startAt.getTime() ||
        updated.remindMinutes !== event.remindMinutes ||
        updated.remindEveryone !== event.remindEveryone ||
        updated.repeat !== event.repeat ||
        updated.repeatUntil?.getTime() !== event.repeatUntil?.getTime();
    if (remindChanged) {
        await clearEventReminders(eventId);
        // O sino de quem pode receber o lembrete guarda quando olhar de novo: passa a valer o horário novo.
        if (updated.remindMinutes !== null) await recheckReminders(updated.workspaceId);
    }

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
