import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { updatePropertySchema } from "@/lib/validations/database";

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
    if (body.config !== undefined) data.config = body.config ?? Prisma.DbNull;

    const property = await prisma.databaseProperty.update({ where: { id: propId }, data });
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
    return Response.json({ ok: true });
}
