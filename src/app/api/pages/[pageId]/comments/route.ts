import { auth } from "@/lib/auth";
import { boardChanged } from "@/lib/board";
import { commentsVersion } from "@/lib/comments-version";
import { prisma } from "@/lib/prisma";
import { pushLater } from "@/lib/push";
import { z } from "zod";

type Ctx = { params: Promise<{ pageId: string }> };

const createSchema = z.object({
    body: z.string().trim().min(1, "Escreva um comentário").max(5000, "Comentário muito longo"),
    mentionIds: z.array(z.string()).default([]),
    rowId: z.string().nullable().default(null),
});

const commentInclude = {
    author: { select: { id: true, name: true, avatar: true, avatarColor: true } },
    mentions: { select: { user: { select: { id: true, name: true } } } },
};

async function getPage(pageId: string, userId: string) {
    const page = await prisma.page.findUnique({
        where: { id: pageId },
        include: { workspace: { include: { members: { select: { userId: true, role: true } } } } },
    });
    const members = page?.workspace.members ?? [];
    return { page, members, member: members.find((m) => m.userId === userId) ?? null };
}

/**
 * Comentários da página ou, com `?rowId=`, de um card dela. Com `?since=`, responde 204, sem conteúdo,
 * se nada mudou desde aquela versão: é o que as páginas abertas perguntam a cada poucos segundos.
 */
export async function GET(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { pageId } = await params;
    const { page, member } = await getPage(pageId, session.user.id);
    if (!page || !member) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const query = new URL(req.url).searchParams;
    const rowId = query.get("rowId");
    const where = { pageId, rowId, ...(rowId && { row: { deletedAt: null } }) };
    const since = query.get("since");
    if (since !== null) {
        const now = await prisma.comment.aggregate({ where, _count: true, _max: { createdAt: true } });
        if (since === commentsVersion(now._count, now._max.createdAt)) return new Response(null, { status: 204 });
    }

    const comments = await prisma.comment.findMany({
        where,
        include: commentInclude,
        orderBy: { createdAt: "asc" },
    });
    return Response.json(comments);
}

export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });
    const authorId = session.user.id;

    const { pageId } = await params;
    const { page, members, member } = await getPage(pageId, authorId);
    if (!page || !member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 422 });
    const { body, rowId } = parsed.data;

    const row = rowId
        ? await prisma.databaseRow.findFirst({ where: { id: rowId, deletedAt: null, database: { pageId } }, select: { databaseId: true } })
        : null;
    if (rowId && !row)
        return Response.json({ error: "Card não encontrado" }, { status: 404 });

    // Só dá para mencionar quem participa do workspace.
    const mentioned = [...new Set(parsed.data.mentionIds)].filter((id) => members.some((m) => m.userId === id));

    const { comment, notifications } = await prisma.$transaction(async (tx) => {
        const created = await tx.comment.create({
            data: { body, pageId, rowId, authorId, mentions: { create: mentioned.map((userId) => ({ userId })) } },
            include: commentInclude,
        });
        const notifications = await tx.notification.createManyAndReturn({
            data: mentioned
                .filter((userId) => userId !== authorId)
                .map((userId) => ({
                    userId,
                    type: "MENTION",
                    data: {
                        commentId: created.id,
                        pageId,
                        rowId,
                        pageTitle: page.title,
                        authorName: created.author!.name,
                        body: body.slice(0, 200),
                    },
                })),
        });
        if (row) await boardChanged(tx, row.databaseId);
        return { comment: created, notifications };
    });
    pushLater(notifications);

    return Response.json(comment, { status: 201 });
}
