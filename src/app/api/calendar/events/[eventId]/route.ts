import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function PATCH(
    req: Request,
    { params }: { params: Promise<{ eventId: string }> }
) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { eventId } = await params;
    const body = await req.json();

    const event = await prisma.calendarEvent.findUnique({
        where: { id: eventId },
        include: { workspace: { include: { members: { where: { userId: session.user.id } } } } },
    });
    if (!event || !event.workspace.members[0]) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const member = event.workspace.members[0];
    const canEdit = event.createdById === session.user.id || ["OWNER", "ADMIN"].includes(member.role);
    if (!canEdit) return Response.json({ error: "Sem permissão" }, { status: 403 });

    const updated = await prisma.calendarEvent.update({
        where: { id: eventId },
        data: {
            ...(body.title !== undefined && { title: body.title }),
            ...(body.description !== undefined && { description: body.description }),
            ...(body.startAt !== undefined && { startAt: new Date(body.startAt) }),
            ...(body.endAt !== undefined && { endAt: body.endAt ? new Date(body.endAt) : null }),
            ...(body.allDay !== undefined && { allDay: body.allDay }),
            ...(body.color !== undefined && { color: body.color }),
        },
        include: { createdBy: { select: { id: true, name: true } } },
    });

    return Response.json(updated);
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

    await prisma.calendarEvent.delete({ where: { id: eventId } });
    return Response.json({ ok: true });
}
