import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { eventInclude, expandEvent, linkablePage, serializeEvent } from "@/lib/calendar";
import { prisma } from "@/lib/prisma";
import { recheckReminders } from "@/lib/reminders";
import { createEventSchema, eventRangeSchema, REPEAT_ENDS_BEFORE_START } from "@/lib/validations/calendar";

export async function GET(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get("workspaceId");
    const pageId = searchParams.get("pageId");
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    if (!workspaceId) return Response.json({ error: "workspaceId obrigatório" }, { status: 400 });
    const range = from && to ? eventRangeSchema.safeParse({ from, to }) : null;
    if (range && !range.success) return Response.json({ error: "Período inválido" }, { status: 400 });

    const member = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: session.user.id } },
    });
    if (!member) return Response.json({ error: "Não autorizado" }, { status: 403 });

    if (!range?.success) {
        const events = await prisma.calendarEvent.findMany({
            where: { workspaceId, ...(pageId ? { pageId } : {}) },
            include: eventInclude,
            orderBy: { startAt: "asc" },
        });
        return Response.json(events.map(serializeEvent));
    }

    // No período: os eventos que começam nele, e os que se repetem desde antes e ainda não acabaram.
    const { from: start, to: end } = range.data;
    const events = await prisma.calendarEvent.findMany({
        where: {
            workspaceId,
            ...(pageId ? { pageId } : {}),
            OR: [
                { startAt: { gte: start, lte: end } },
                { repeat: { not: null }, startAt: { lte: end }, OR: [{ repeatUntil: null }, { repeatUntil: { gte: start } }] },
            ],
        },
        include: eventInclude,
    });
    const items = events.flatMap((e) => expandEvent(e, start, end));
    items.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
    return Response.json(items);
}

export async function POST(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const body = await readBody(req, createEventSchema);
    if (body.error) return body.error;
    const { workspaceId, pageId, title, description, startAt, endAt, allDay, color, remindMinutes, remindEveryone, repeat, repeatUntil } = body.data;
    if (repeat && repeatUntil && repeatUntil < startAt) return Response.json({ error: REPEAT_ENDS_BEFORE_START }, { status: 422 });

    const member = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: session.user.id } },
    });
    if (!member || member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    if (pageId && !(await linkablePage(pageId, workspaceId))) {
        return Response.json({ error: "Página não encontrada" }, { status: 404 });
    }

    const event = await prisma.calendarEvent.create({
        data: {
            title,
            description: description || null,
            startAt,
            endAt: endAt ?? null,
            allDay: allDay ?? false,
            color: color ?? "blue",
            remindMinutes: remindMinutes ?? null,
            remindEveryone: remindEveryone ?? false,
            repeat: repeat ?? null,
            repeatUntil: repeat ? (repeatUntil ?? null) : null,
            workspaceId,
            pageId: pageId || null,
            createdById: session.user.id,
        },
        include: eventInclude,
    });
    // O sino de quem pode receber o lembrete guarda quando olhar de novo: passa a contar este evento.
    if (event.remindMinutes !== null) await recheckReminders(workspaceId);

    return Response.json(serializeEvent(event), { status: 201 });
}
