import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import type { EditorNode } from "@/lib/markdown";
import { prisma } from "@/lib/prisma";
import { occurrences } from "@/lib/recurrence";
import { findSnippet, fold, paragraphs, roughPattern, SEARCH_KINDS, type SearchResult } from "@/lib/search";

/** Quantos resultados buscar de cada tipo, e quantos mostrar de cada um. */
const LIMIT = 20;
const PER_KIND = 8;
const ZONE = "America/Sao_Paulo";

interface PageMatch {
    id: string;
    title: string;
    icon: string | null;
    content: EditorNode | null;
    inTitle: boolean;
}

interface CardMatch {
    id: string;
    pageId: string;
    board: string;
    title: string | null;
    text: string;
    inTitle: boolean;
}

interface EventMatch {
    id: string;
    title: string;
    description: string | null;
    startAt: Date;
    endAt: Date | null;
    allDay: boolean;
    repeat: string | null;
    repeatUntil: Date | null;
    skipDates: Date[];
    inTitle: boolean;
}

interface CommentMatch {
    id: string;
    pageId: string;
    rowId: string | null;
    page: string;
    card: string | null;
    /** null: a conta foi excluída. */
    author: string | null;
    body: string;
}

const monthOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit" }).format(d);

const yearOf = (d: Date) => new Intl.DateTimeFormat("en", { timeZone: ZONE, year: "numeric" }).format(d);

/** "qui., 17 de dez., 09:00", no horário de Brasília; o ano só aparece se não for o atual. */
function when(d: Date, allDay: boolean, now: Date) {
    return new Intl.DateTimeFormat("pt-BR", {
        timeZone: ZONE,
        weekday: "short",
        day: "numeric",
        month: "short",
        ...(yearOf(d) !== yearOf(now) && { year: "numeric" }),
        ...(allDay ? {} : { hour: "2-digit", minute: "2-digit" }),
    }).format(d);
}

/** Busca em páginas, cards (com a checklist), eventos do calendário e comentários, nos workspaces da pessoa. */
export async function GET(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });
    const userId = session.user.id;

    const { searchParams } = new URL(req.url);
    const q = fold((searchParams.get("q") ?? "").normalize("NFC").trim().replace(/\s+/g, " ").slice(0, 200));
    if (q.length < 2) return Response.json([]);

    // planno_fold faz no banco o mesmo que fold, e os índices de trigramas da busca são sobre ela. Eles
    // só servem a partir de 3 letras: antes disso, uma expressão com as letras equivalentes evita
    // normalizar todos os textos, que numa busca de 2 letras quase sempre batem.
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const rough = q.length < 3 ? roughPattern(q) : null;
    const contains = (text: Prisma.Sql) => (rough ? Prisma.sql`${text} ~ ${rough}` : Prisma.sql`planno_fold(${text}) LIKE ${pattern}`);

    const [pages, cards, events, comments] = await Promise.all([
        prisma.$queryRaw<PageMatch[]>`
            SELECT p.id, p.title, p.icon, b.content, ${contains(Prisma.sql`p.title`)} AS "inTitle"
            FROM pages p
            JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.user_id = ${userId}
            LEFT JOIN LATERAL (
                SELECT content FROM blocks WHERE page_id = p.id AND type = 'TEXT' AND NOT p.is_database ORDER BY "order" LIMIT 1
            ) b ON true
            WHERE NOT p.deleted AND NOT p.archived AND (
                ${contains(Prisma.sql`p.title`)}
                OR (NOT p.is_database AND p.id IN (
                    SELECT page_id FROM blocks WHERE type = 'TEXT' AND search_text LIKE ${pattern}
                ))
            )
            ORDER BY "inTitle" DESC, p.updated_at DESC
            LIMIT ${LIMIT}`,
        prisma.$queryRaw<CardMatch[]>`
            -- Primeiro os quadros da pessoa: a busca curta, sem índice, só lê os cards deles.
            WITH boards AS MATERIALIZED (
                SELECT d.id, p.id AS page_id, p.title FROM databases d
                JOIN pages p ON p.id = d.page_id AND NOT p.deleted AND NOT p.archived
                JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.user_id = ${userId}
            )
            SELECT found.*,
                -- O título só dos que vão aparecer, e não de todos os cards que bateram.
                (SELECT tv.value #>> '{}' FROM database_values tv JOIN database_properties tp ON tp.id = tv.property_id
                 WHERE tv.row_id = found.id AND tp.type = 'TITLE' LIMIT 1) AS title
            FROM (
                SELECT DISTINCT ON (r.id) r.id, b.page_id AS "pageId", b.title AS board, h.text, h."inTitle", r.updated_at
                FROM (
                    -- Campos de texto do card e itens da checklist; num mesmo card, vale primeiro o título, depois os campos.
                    SELECT v.row_id, v.value #>> '{}' AS text, prop.type = 'TITLE' AS "inTitle", 0 AS rank
                    FROM boards bb
                    JOIN database_properties prop ON prop.database_id = bb.id AND prop.type IN ('TITLE', 'TEXT', 'URL', 'EMAIL')
                    JOIN database_values v ON v.property_id = prop.id
                    WHERE jsonb_typeof(v.value) = 'string' AND ${contains(Prisma.sql`v.value #>> '{}'`)}
                    UNION ALL
                    SELECT ci.row_id, ci.text, false, 1 FROM boards bb
                    JOIN database_rows cr ON cr.database_id = bb.id
                    JOIN checklist_items ci ON ci.row_id = cr.id
                    WHERE ${contains(Prisma.sql`ci.text`)}
                ) h
                JOIN database_rows r ON r.id = h.row_id AND r.deleted_at IS NULL
                JOIN boards b ON b.id = r.database_id
                ORDER BY r.id, h."inTitle" DESC, h.rank
            ) found
            ORDER BY "inTitle" DESC, updated_at DESC
            LIMIT ${LIMIT}`,
        prisma.$queryRaw<EventMatch[]>`
            SELECT e.id, e.title, e.description, e.start_at AS "startAt", e.end_at AS "endAt", e.all_day AS "allDay",
                e.repeat, e.repeat_until AS "repeatUntil", e.skip_dates AS "skipDates", ${contains(Prisma.sql`e.title`)} AS "inTitle"
            FROM calendar_events e
            JOIN workspace_members m ON m.workspace_id = e.workspace_id AND m.user_id = ${userId}
            WHERE ${contains(Prisma.sql`e.title`)} OR ${contains(Prisma.sql`coalesce(e.description, '')`)}
            ORDER BY "inTitle" DESC, e.start_at DESC
            LIMIT ${LIMIT}`,
        prisma.$queryRaw<CommentMatch[]>`
            SELECT c.id, c.page_id AS "pageId", c.row_id AS "rowId", p.title AS page, u.name AS author, c.body,
                (SELECT tv.value #>> '{}' FROM database_values tv JOIN database_properties tp ON tp.id = tv.property_id
                 WHERE c.row_id IS NOT NULL AND tv.row_id = c.row_id AND tp.type = 'TITLE' LIMIT 1) AS card
            FROM comments c
            JOIN pages p ON p.id = c.page_id AND NOT p.deleted AND NOT p.archived
            JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.user_id = ${userId}
            LEFT JOIN users u ON u.id = c.author_id
            WHERE ${contains(Prisma.sql`c.body`)}
                AND NOT EXISTS (SELECT 1 FROM database_rows r WHERE r.id = c.row_id AND r.deleted_at IS NOT NULL)
            ORDER BY c.created_at DESC
            LIMIT ${LIMIT}`,
    ]);

    const now = new Date();

    const matches = [
        ...pages.map(({ id, title, icon, content, inTitle }) => ({
            inTitle,
            result: {
                kind: "page",
                href: `/paginas/${id}`,
                title: title || "Sem título",
                icon,
                snippet: inTitle || !content ? undefined : paragraphs(content).map((text) => findSnippet(text, q)).find(Boolean),
            } satisfies SearchResult,
        })),
        ...cards.map(({ id, pageId, title, board, text, inTitle }) => ({
            inTitle,
            result: {
                kind: "card",
                href: `/paginas/${pageId}?card=${id}`,
                title: title || "Sem título",
                icon: null,
                board,
                snippet: inTitle ? undefined : findSnippet(text, q),
            } satisfies SearchResult,
        })),
        ...events.map((e) => {
            // Evento que se repete abre na próxima vez que acontece; se já acabou, na primeira.
            const next = e.repeat ? occurrences(e, now, new Date(now.getTime() + 400 * 86_400_000))[0]?.startAt : undefined;
            const at = next ?? e.startAt;
            const qs = new URLSearchParams({ mes: monthOf(at), evento: e.id, ...(next ? { inicio: next.toISOString() } : {}) });
            return {
                inTitle: e.inTitle,
                result: {
                    kind: "event",
                    href: `/calendario?${qs}`,
                    title: e.title || "Sem título",
                    icon: null,
                    detail: (e.repeat ? "Repete · " : "") + when(at, e.allDay, now),
                    snippet: e.inTitle ? undefined : findSnippet(e.description ?? "", q),
                } satisfies SearchResult,
            };
        }),
        ...comments.map((c) => ({
            inTitle: false,
            result: {
                kind: "comment",
                href: c.rowId ? `/paginas/${c.pageId}?card=${c.rowId}` : `/paginas/${c.pageId}`,
                title: (c.rowId ? c.card : c.page) || "Sem título",
                icon: null,
                detail: c.author ? `Comentário de ${c.author}` : "Comentário",
                snippet: findSnippet(c.body, q),
            } satisfies SearchResult,
        })),
    ];

    // Sem trecho, o texto só combinava juntando o fim de um parágrafo com o começo do outro.
    // Os resultados vêm agrupados por tipo; em cada grupo, primeiro os que têm a busca no título.
    const found = matches.filter((m) => m.inTitle || m.result.snippet);
    const results: SearchResult[] = SEARCH_KINDS.flatMap((kind) =>
        found
            .filter((m) => m.result.kind === kind)
            .sort((a, b) => Number(b.inTitle) - Number(a.inTitle))
            .slice(0, PER_KIND)
            .map((m) => m.result)
    );
    return Response.json(results);
}
