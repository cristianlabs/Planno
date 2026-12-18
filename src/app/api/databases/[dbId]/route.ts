import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { databaseContent } from "@/lib/database-query";

type Ctx = { params: Promise<{ dbId: string }> };

const notFound = () => Response.json({ error: "Não encontrado" }, { status: 404 });

/** Com mais cards mudados que isto, vale mais mandar o quadro inteiro. */
const MAX_CHANGED = 300;

/**
 * O quadro inteiro. Com `?since=N`, responde 204, sem conteúdo, se ele ainda está na versão N: é o
 * que os quadros abertos perguntam a cada poucos segundos, então essa resposta não lê os cards.
 *
 * Com `?since=N&changes=1`, se mudou, manda só os cards que mudaram depois da versão N (`changed`),
 * os que foram para a lixeira (`removed`) e quantos cards o quadro tem (`total`), para a tela conferir;
 * campos, visões e filtros vão inteiros, que são poucos. Mudanças demais vêm como o quadro inteiro.
 */
export async function GET(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId } = await params;
    const current = await prisma.database.findFirst({
        where: { id: dbId, page: { workspace: { members: { some: { userId: session.user.id } } } } },
        select: { version: true },
    });
    if (!current) return notFound();
    const query = new URL(req.url).searchParams;
    const since = query.get("since");
    if (since === String(current.version)) return new Response(null, { status: 204 });

    const sinceVersion = Number(since);
    if (query.get("changes") === "1" && Number.isInteger(sinceVersion) && sinceVersion >= 0 && sinceVersion < current.version) {
        const changedWhere = { databaseId: dbId, OR: [{ changedVersion: { gt: sinceVersion } }, { changedPending: true }] };
        const [count, total] = await Promise.all([
            prisma.databaseRow.count({ where: changedWhere }),
            prisma.databaseRow.count({ where: { databaseId: dbId, deletedAt: null } }),
        ]);
        if (count <= MAX_CHANGED) {
            const { rows: _all, ...rest } = databaseContent;
            const [board, changed] = await Promise.all([
                prisma.database.findUnique({ where: { id: dbId }, select: rest }),
                prisma.databaseRow.findMany({
                    where: changedWhere,
                    orderBy: { order: "asc" },
                    select: { ...databaseContent.rows.select, deletedAt: true },
                }),
            ]);
            if (!board) return notFound();
            return Response.json({
                ...board,
                version: current.version,
                changed: changed.filter((r) => r.deletedAt === null).map(({ deletedAt: _d, ...row }) => row),
                removed: changed.filter((r) => r.deletedAt !== null).map((r) => r.id),
                total,
            });
        }
    }

    const db = await prisma.database.findUnique({ where: { id: dbId }, select: { id: true, pageId: true, ...databaseContent } });
    if (!db) return notFound();
    // A versão é a lida antes dos cards: se algo mudou no meio, a próxima consulta busca de novo.
    return Response.json({ ...db, version: current.version });
}
