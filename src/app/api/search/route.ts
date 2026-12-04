import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import type { EditorNode } from "@/lib/markdown";
import { prisma } from "@/lib/prisma";
import { ACCENTED, findSnippet, fold, paragraphs, PLAIN, type SearchResult } from "@/lib/search";

const LIMIT = 20;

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

/** Busca em títulos e textos das páginas e nos cards, nos workspaces da pessoa. */
export async function GET(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });
    const userId = session.user.id;

    const { searchParams } = new URL(req.url);
    const q = fold((searchParams.get("q") ?? "").normalize("NFC").trim().replace(/\s+/g, " ").slice(0, 200));
    if (q.length < 2) return Response.json([]);

    const contains = (text: Prisma.Sql) =>
        Prisma.sql`strpos(lower(translate(normalize(${text}), ${ACCENTED}, ${PLAIN})), ${q}) > 0`;

    const [pages, cards] = await Promise.all([
        prisma.$queryRaw<PageMatch[]>`
            SELECT p.id, p.title, p.icon, b.content, ${contains(Prisma.sql`p.title`)} AS "inTitle"
            FROM pages p
            JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.user_id = ${userId}
            LEFT JOIN LATERAL (
                SELECT content FROM blocks WHERE page_id = p.id AND type = 'TEXT' AND NOT p.is_database ORDER BY "order" LIMIT 1
            ) b ON true
            WHERE NOT p.deleted AND NOT p.archived AND (
                ${contains(Prisma.sql`p.title`)}
                OR ${contains(Prisma.sql`(SELECT string_agg(t #>> '{}', '') FROM jsonb_path_query(b.content, 'strict $.**.text') t)`)}
            )
            ORDER BY "inTitle" DESC, p.updated_at DESC
            LIMIT ${LIMIT}`,
        prisma.$queryRaw<CardMatch[]>`
            SELECT * FROM (
                SELECT DISTINCT ON (r.id) r.id, p.id AS "pageId", p.title AS board, v.value #>> '{}' AS text,
                    prop.type = 'TITLE' AS "inTitle", r.updated_at,
                    (SELECT tv.value #>> '{}' FROM database_values tv JOIN database_properties tp ON tp.id = tv.property_id
                     WHERE tv.row_id = r.id AND tp.type = 'TITLE' LIMIT 1) AS title
                FROM database_values v
                JOIN database_properties prop ON prop.id = v.property_id AND prop.type IN ('TITLE', 'TEXT', 'URL', 'EMAIL')
                JOIN database_rows r ON r.id = v.row_id
                JOIN databases d ON d.id = r.database_id
                JOIN pages p ON p.id = d.page_id AND NOT p.deleted AND NOT p.archived
                JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.user_id = ${userId}
                WHERE ${contains(Prisma.sql`v.value #>> '{}'`)}
                ORDER BY r.id, "inTitle" DESC
            ) found
            ORDER BY "inTitle" DESC, updated_at DESC
            LIMIT ${LIMIT}`,
    ]);

    const matches = [
        ...pages.map(({ id, title, icon, content, inTitle }) => ({
            inTitle,
            result: {
                href: `/paginas/${id}`,
                title: title || "Sem título",
                icon,
                snippet: inTitle || !content ? undefined : paragraphs(content).map((text) => findSnippet(text, q)).find(Boolean),
            } satisfies SearchResult,
        })),
        ...cards.map(({ id, pageId, title, board, text, inTitle }) => ({
            inTitle,
            result: {
                href: `/paginas/${pageId}?card=${id}`,
                title: title || "Sem título",
                icon: null,
                board,
                snippet: inTitle ? undefined : findSnippet(text, q),
            } satisfies SearchResult,
        })),
    ];

    // Sem trecho, o texto só combinava juntando o fim de um parágrafo com o começo do outro.
    const results: SearchResult[] = matches
        .filter((m) => m.inTitle || m.result.snippet)
        .sort((a, b) => Number(b.inTitle) - Number(a.inTitle))
        .slice(0, LIMIT)
        .map((m) => m.result);
    return Response.json(results);
}
