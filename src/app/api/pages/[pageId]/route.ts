import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { updatePageSchema } from "@/lib/validations/page";

type Ctx = { params: Promise<{ pageId: string }> };

async function getPageAndCheckAccess(pageId: string, userId: string) {
    const page = await prisma.page.findUnique({
        where: { id: pageId },
        include: { workspace: { include: { members: { where: { userId } } } } },
    });
    if (!page) return { page: null, member: null };
    const member = page.workspace.members[0];
    return { page, member };
}
export async function GET(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) {
        return Response.json({ error: "Não autorizado" }, { status: 401 });
    }
    const { pageId } = await params;
    const { page, member } = await getPageAndCheckAccess(pageId, session.user.id);

    if (!page || !member) {
        return Response.json({ error: "Não encontrado" }, { status: 404 });
    }
    return Response.json({ page });
}

export async function PATCH(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) {
        return Response.json({ error: "Não autorizado" }, { status: 401 });
    }
    const { pageId } = await params;
    const { page, member } = await getPageAndCheckAccess(pageId, session.user.id);

    if (!page || !member) {
        return Response.json({ error: "Não encontrado" }, { status: 404 });
    }

    const body = await req.json();
    const result = updatePageSchema.safeParse(body);
    if (!result.success) {
        return Response.json({ Errors: result.error.flatten().fieldErrors }, { status: 422 })
    }

    const { favorite, ...data } = result.data;
    const editsPage = Object.keys(data).length > 0;
    if (editsPage && member.role === "GUEST") {
        return Response.json({ error: "Acesso negado" }, { status: 403 });
    }

    // O favorito é de cada pessoa, por isso não altera a página.
    if (favorite !== undefined) {
        const key = { userId: session.user.id, pageId };
        if (favorite) await prisma.favorite.upsert({ where: { userId_pageId: key }, create: key, update: {} });
        else await prisma.favorite.deleteMany({ where: key });
    }
    if (!editsPage) return Response.json({ favorite });

    const updated = await prisma.page.update({
        where: { id: pageId },
        data: {
            ...data,
            ...(data.deleted === true
                ? { deletedAt: new Date() }
                : data.deleted === false
                    ? { deletedAt: null }
                    : {}),
            updatedById: session.user.id,
        },
    });

    return Response.json(favorite === undefined ? updated : { ...updated, favorite });
}

export async function DELETE(_req: Request, {params}: Ctx){
    const session = await auth();
    if(!session?.user?.id){
        return Response.json({error:"Não autorizado"}, {status: 401});
    }
    const {pageId} = await params;
    const {page, member} = await getPageAndCheckAccess(pageId, session.user.id);

    if(!page || !member){
        return Response.json({error:"Não encontrado"}, {status: 404});
    }
    if(!["OWNER", "ADMIN"].includes(member.role)){
        return Response.json({error:"Acesso negado"}, {status: 403});
    }

    await prisma.page.delete({where:{id: pageId}});

    return new Response(null, {status: 204});
}