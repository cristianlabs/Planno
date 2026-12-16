import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { Prisma } from "@prisma/client";
import { boardChanged } from "@/lib/board";
import { prisma } from "@/lib/prisma";
import { applyOptionChange } from "@/lib/options";
import { updatePropertySchema } from "@/lib/validations/database";
import type { PropertyConfig } from "@/types/database";

type Ctx = { params: Promise<{ dbId: string; propId: string }> };

async function getMember(dbId: string, userId: string) {
    const db = await prisma.database.findUnique({
        where: { id: dbId },
        include: { page: { include: { workspace: { include: { members: { where: { userId } } } } } } },
    });
    return db?.page.workspace.members[0] ?? null;
}

export async function PATCH(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId, propId } = await params;
    const member = await getMember(dbId, session.user.id);
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const current = await prisma.databaseProperty.findUnique({ where: { id: propId, databaseId: dbId } });
    if (!current) return Response.json({ error: "Não encontrado" }, { status: 404 });

    const parsed = await readBody(req, updatePropertySchema);
    if (parsed.error) return parsed.error;
    const body = parsed.data;
    if (body.type !== undefined && body.type !== current.type && (current.type === "TITLE" || body.type === "TITLE"))
        return Response.json({ error: "Não é possível alterar o tipo do título" }, { status: 400 });

    const data: Prisma.DatabasePropertyUpdateInput = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.type !== undefined) data.type = body.type;

    const property = await prisma.$transaction(async (tx) => {
        if (!body.option) return tx.databaseProperty.update({ where: { id: propId }, data });
        // Trava o campo até o fim: outra mudança de opção espera esta terminar e parte da lista já salva.
        await tx.$queryRaw`SELECT id FROM database_properties WHERE id = ${propId} FOR UPDATE`;
        const locked = await tx.databaseProperty.findUniqueOrThrow({ where: { id: propId } });
        const config = (locked.config ?? {}) as PropertyConfig;
        const options = applyOptionChange(config.options ?? [], body.option);
        return tx.databaseProperty.update({
            where: { id: propId },
            data: { ...data, config: { ...config, options } as unknown as Prisma.InputJsonObject },
        });
    });
    await boardChanged(prisma, dbId);
    return Response.json(property);
}

export async function DELETE(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { dbId, propId } = await params;
    const member = await getMember(dbId, session.user.id);
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });

    const prop = await prisma.databaseProperty.findUnique({ where: { id: propId, databaseId: dbId } });
    if (!prop) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (prop.type === "TITLE") return Response.json({ error: "Não é possível remover o título" }, { status: 400 });

    await prisma.databaseProperty.delete({ where: { id: propId } });
    await boardChanged(prisma, dbId);
    return Response.json({ ok: true });
}
