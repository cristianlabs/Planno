import { readBody } from "@/lib/api";
import { automationProblem, automationSchema, MAX_AUTOMATIONS } from "@/lib/automations";
import { denyFilterEdit } from "@/lib/board-filters";
import { prisma } from "@/lib/prisma";
import type { DbProperty } from "@/types/database";

type Ctx = { params: Promise<{ dbId: string }> };

const select = { id: true, trigger: true, actions: true, enabled: true } as const;

/** As automações do quadro, da mais antiga para a mais nova: é a ordem em que agem. Convidado não vê. */
export async function GET(_req: Request, { params }: Ctx) {
    const { dbId } = await params;
    const denied = await denyFilterEdit(dbId);
    if (denied) return denied;

    const automations = await prisma.boardAutomation.findMany({ where: { databaseId: dbId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select });
    return Response.json(automations);
}

export async function POST(req: Request, { params }: Ctx) {
    const { dbId } = await params;
    const denied = await denyFilterEdit(dbId);
    if (denied) return denied;

    const body = await readBody(req, automationSchema);
    if (body.error) return body.error;
    const { trigger, actions } = body.data;

    const [properties, members, count] = await Promise.all([
        prisma.databaseProperty.findMany({ where: { databaseId: dbId } }) as Promise<DbProperty[]>,
        prisma.workspaceMember.findMany({ where: { workspace: { pages: { some: { database: { id: dbId } } } } }, select: { userId: true } }),
        prisma.boardAutomation.count({ where: { databaseId: dbId } }),
    ]);
    if (count >= MAX_AUTOMATIONS)
        return Response.json({ error: `O quadro já tem ${MAX_AUTOMATIONS} automações, o máximo. Exclua uma para criar outra.` }, { status: 422 });
    const problem = automationProblem(trigger, actions, properties, members.map((m) => ({ id: m.userId })));
    if (problem) return Response.json({ error: problem }, { status: 422 });

    const automation = await prisma.boardAutomation.create({ data: { databaseId: dbId, trigger, actions }, select });
    return Response.json(automation, { status: 201 });
}
