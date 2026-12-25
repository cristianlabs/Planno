import { z } from "zod";
import { readBody } from "@/lib/api";
import { denyFilterEdit, filterWriteError } from "@/lib/board-filters";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ dbId: string; automationId: string }> };

const updateSchema = z.object({ enabled: z.boolean() });

/** Liga ou desliga a automação, sem perder a regra. */
export async function PATCH(req: Request, { params }: Ctx) {
    const { dbId, automationId } = await params;
    const denied = await denyFilterEdit(dbId);
    if (denied) return denied;

    const body = await readBody(req, updateSchema);
    if (body.error) return body.error;
    try {
        const automation = await prisma.boardAutomation.update({
            where: { id: automationId, databaseId: dbId },
            data: { enabled: body.data.enabled },
            select: { id: true, trigger: true, conditions: true, actions: true, enabled: true },
        });
        return Response.json(automation);
    } catch (e) {
        return filterWriteError(e);
    }
}

export async function DELETE(_req: Request, { params }: Ctx) {
    const { dbId, automationId } = await params;
    const denied = await denyFilterEdit(dbId);
    if (denied) return denied;

    try {
        await prisma.boardAutomation.delete({ where: { id: automationId, databaseId: dbId } });
        return Response.json({ ok: true });
    } catch (e) {
        return filterWriteError(e);
    }
}
