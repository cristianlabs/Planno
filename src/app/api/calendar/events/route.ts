import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { eventInclude, linkablePage, serializeEvent } from "@/lib/calendar";
import { prisma } from "@/lib/prisma";
import { createEventSchema, eventRangeSchema } from "@/lib/validations/calendar";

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

    const events = await prisma.calendarEvent.findMany({
        where: {
            workspaceId,
            ...(pageId ? { pageId } : {}),
            ...(range?.success ? { startAt: { gte: range.data.from, lte: range.data.to } } : {}),
        },
        include: eventInclude,
        orderBy: { startAt: "asc" },
    });

    return Response.json(events.map(serializeEvent));
}

export async function POST(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const body = await readBody(req, createEventSchema);
    if (body.error) return body.error;
    const { workspaceId, pageId, title, description, startAt, endAt, allDay, color, remindMinutes, remindEveryone } = body.data;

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
            workspaceId,
            pageId: pageId || null,
            createdById: session.user.id,
        },
        include: eventInclude,
    });

    return Response.json(serializeEvent(event), { status: 201 });
}
