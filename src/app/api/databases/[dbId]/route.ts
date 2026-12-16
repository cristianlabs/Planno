import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { databaseContent } from "@/lib/database-query";

type Ctx = { params: Promise<{ dbId: string }> };

const notFound = () => Response.json({ error: "Não encontrado" }, { status: 404 });

/**
 * O quadro inteiro. Com `?since=N`, responde 204, sem conteúdo, se ele ainda está na versão N: é o
 * que os quadros abertos perguntam a cada poucos segundos, então essa resposta não lê os cards.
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
    if (new URL(req.url).searchParams.get("since") === String(current.version)) return new Response(null, { status: 204 });

    const db = await prisma.database.findUnique({ where: { id: dbId }, select: { id: true, pageId: true, ...databaseContent } });
    if (!db) return notFound();
    // A versão é a lida antes dos cards: se algo mudou no meio, a próxima consulta busca de novo.
    return Response.json({ ...db, version: current.version });
}
