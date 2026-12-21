import { createHash } from "node:crypto";
import { z } from "zod";
import { commentsVersion } from "@/lib/comments-version";
import { prisma } from "@/lib/prisma";

/**
 * As telas abertas perguntam a cada poucos segundos se algo mudou. Em vez de um pedido para cada
 * parte da tela, as perguntas do mesmo momento vão juntas para /api/live, que responde só se mudou;
 * a tela então busca o que precisa pela rota de sempre. Mudança é rara, e assim a pergunta que quase
 * sempre volta "nada mudou" custa um pedido e uma conferência de sessão, e não quatro ou cinco.
 */
export const liveQuestionSchema = z.discriminatedUnion("kind", [
    /** Texto da página. `editorId`: a tela que pergunta, para não avisar da própria mudança. */
    z.object({ kind: z.literal("content"), pageId: z.string().max(100), since: z.string().max(100), editorId: z.string().max(100) }),
    /** Título e ícone, como a tela os tem. */
    z.object({ kind: z.literal("header"), pageId: z.string().max(100), title: z.string().max(1000), icon: z.string().max(100).nullable() }),
    /** Comentários da página (não os de card). */
    z.object({ kind: z.literal("comments"), pageId: z.string().max(100), since: z.string().max(100) }),
    /** Lista de páginas da barra lateral. */
    z.object({ kind: z.literal("pages"), workspaceId: z.string().max(100), since: z.string().max(100) }),
    /** Quadro inteiro. */
    z.object({ kind: z.literal("board"), dbId: z.string().max(100), since: z.string().max(100) }),
    /** Avisos do sino de quem pergunta. */
    z.object({ kind: z.literal("notifications"), since: z.string().max(100) }),
]);
export type LiveQuestion = z.infer<typeof liveQuestionSchema>;

/** Mais que isso numa tela só não acontece: é proteção contra pedidos montados à mão. */
export const MAX_QUESTIONS = 10;

export const liveSchema = z.object({ questions: z.array(liveQuestionSchema).max(MAX_QUESTIONS) });

/** true: mudou; false: não mudou; null: não existe ou a pessoa não tem acesso. */
export type LiveAnswer = boolean | null;

/** Versão do texto que a tela de uma página tem: a data do último salvamento. */
export async function contentState(pageId: string) {
    const now = await prisma.block.findFirst({
        where: { pageId, type: "TEXT" },
        orderBy: { order: "asc" },
        select: { updatedAt: true, editorId: true },
    });
    return { version: now?.updatedAt.toISOString() ?? "", editorId: now?.editorId ?? null };
}

/** O texto mudou para quem tem a versão `since`? A mudança da própria tela não conta. */
export function contentChanged(state: { version: string; editorId: string | null }, since: string, editorId: string | null) {
    const own = !!state.editorId && state.editorId === editorId;
    return state.version !== since && !own;
}

export async function commentsState(pageId: string, rowId: string | null = null) {
    const where = { pageId, rowId, ...(rowId && { row: { deletedAt: null } }) };
    const now = await prisma.comment.aggregate({ where, _count: true, _max: { createdAt: true } });
    return commentsVersion(now._count, now._max.createdAt);
}

/** Páginas do workspace como a barra lateral mostra, e a versão dessa lista. */
export async function workspacePages(workspaceId: string, userId: string) {
    const pages = await prisma.page.findMany({
        where: { workspaceId },
        select: {
            id: true, title: true, icon: true, favorites: { where: { userId } }, archived: true, deleted: true, parentId: true,
            createdAt: true, updatedAt: true, _count: { select: { children: true, blocks: true } },
        },
        orderBy: { createdAt: "desc" },
    });
    const list = pages.map(({ favorites, ...page }) => ({ ...page, favorite: favorites.length > 0 }));
    return { list, version: createHash("sha256").update(JSON.stringify(list)).digest("base64url") };
}

/**
 * Versão dos avisos da pessoa: quantos há, quantos não lidos e o mais novo. `due`: está na hora de
 * criar avisos de prazo ou lembretes de evento, o que só a rota do sino faz; a tela então busca a lista.
 */
export async function notificationsState(userId: string, now = new Date()) {
    const [groups, user] = await Promise.all([
        prisma.notification.groupBy({ by: ["read"], where: { userId }, _count: { _all: true }, _max: { createdAt: true } }),
        prisma.user.findUnique({ where: { id: userId }, select: { remindersCheckAt: true } }),
    ]);
    const count = (read: boolean) => groups.find((g) => g.read === read)?._count._all ?? 0;
    const latest = Math.max(0, ...groups.map((g) => g._max.createdAt?.getTime() ?? 0));
    const checkAt = user?.remindersCheckAt;
    return { version: `${count(false)}-${count(true)}-${latest}`, due: !checkAt || checkAt <= now };
}

/** Responde as perguntas de uma tela, na mesma ordem. */
export async function answer(userId: string, questions: LiveQuestion[]): Promise<LiveAnswer[]> {
    const pageIds = [...new Set(questions.flatMap((q) => ("pageId" in q ? [q.pageId] : [])))];
    const dbIds = [...new Set(questions.flatMap((q) => (q.kind === "board" ? [q.dbId] : [])))];
    const workspaceIds = [...new Set(questions.flatMap((q) => (q.kind === "pages" ? [q.workspaceId] : [])))];
    const member = { workspace: { members: { some: { userId } } } };

    // O acesso de todas as perguntas em três consultas, e não uma por pergunta.
    const [pages, boards, memberships] = await Promise.all([
        pageIds.length
            ? prisma.page.findMany({ where: { id: { in: pageIds }, ...member }, select: { id: true, title: true, icon: true } })
            : [],
        dbIds.length
            ? prisma.database.findMany({ where: { id: { in: dbIds }, page: member }, select: { id: true, version: true } })
            : [],
        workspaceIds.length
            ? prisma.workspaceMember.findMany({ where: { userId, workspaceId: { in: workspaceIds } }, select: { workspaceId: true } })
            : [],
    ]);
    const pageById = new Map(pages.map((p) => [p.id, p]));
    const boardById = new Map(boards.map((b) => [b.id, b]));
    const workspaces = new Set(memberships.map((m) => m.workspaceId));

    return Promise.all(
        questions.map(async (q): Promise<LiveAnswer> => {
            switch (q.kind) {
                case "content":
                    if (!pageById.has(q.pageId)) return null;
                    return contentChanged(await contentState(q.pageId), q.since, q.editorId);
                case "header": {
                    const page = pageById.get(q.pageId);
                    return page ? page.title !== q.title || page.icon !== q.icon : null;
                }
                case "comments":
                    if (!pageById.has(q.pageId)) return null;
                    return (await commentsState(q.pageId)) !== q.since;
                case "pages":
                    if (!workspaces.has(q.workspaceId)) return null;
                    return (await workspacePages(q.workspaceId, userId)).version !== q.since;
                case "board": {
                    const board = boardById.get(q.dbId);
                    return board ? String(board.version) !== q.since : null;
                }
                case "notifications": {
                    const state = await notificationsState(userId);
                    return state.due || state.version !== q.since;
                }
            }
        })
    );
}
