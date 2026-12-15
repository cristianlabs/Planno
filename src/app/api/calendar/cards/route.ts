import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { datedCards } from "@/lib/tasks";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const query = z
    .object({ workspaceId: z.string().min(1), from: day, to: day, pageId: z.string().min(1).optional() })
    .refine((q) => q.from <= q.to);

/** Cards com prazo no período, para aparecerem no calendário. Convidados também veem. */
export async function GET(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const params = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!params.success) return Response.json({ error: "Período inválido" }, { status: 400 });
    const { workspaceId, from, to, pageId } = params.data;

    const member = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: session.user.id } },
    });
    if (!member) return Response.json({ error: "Não autorizado" }, { status: 403 });

    return Response.json(await datedCards(workspaceId, from, to, pageId));
}
