import type { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { recordVersion } from "@/lib/page-versions";
import { prisma } from "@/lib/prisma";
import { saveContentSchema } from "@/lib/validations/page";

type Ctx = {params : Promise<{pageId: string}>};

async function getMember(pageId: string, userId: string){
    const page = await prisma.page.findUnique({
        where:{id: pageId},
        include:{workspace:{include:{members:{where:{userId}}}}},
    })
    return {page, member:page?.workspace.members[0] ?? null};
}

export async function GET(_req: Request, {params}: Ctx){
    const session = await auth();
    if (!session?.user?.id) return  Response.json({error: "Não autorizado"}, {status: 401});
    const {pageId} = await params;
    const {page, member} = await getMember(pageId, session.user.id);
    if(!page || !member) return Response.json({error:"Não encontrado"}, {status: 404});
    const block = await prisma.block.findFirst({
        where:{pageId, type:"TEXT"},
        orderBy:{order: "asc"},
    });

    return Response.json({content: block?.content ?? null});
}

export async function PUT(req: Request, {params}: Ctx){
    const session = await auth();
    if(!session?.user?.id) return Response.json({error:"Não autorizado"}, {status:401});

    const {pageId} = await params;
    const {page, member} = await getMember(pageId, session.user.id);

    if(!page || !member) return Response.json({error:"Não encontrado"}, {status: 404});
    if(member.role === "GUEST") return Response.json({error: "Acesso negado"}, {status: 403});

    const parsed = saveContentSchema.safeParse(await req.json().catch(() => null));
    if(!parsed.success) return Response.json({error:"Dados inválidos"}, {status:422});
    const {version, editorId, copyOnConflict} = parsed.data;
    const content = parsed.data.content as Prisma.InputJsonObject;

    const result = await prisma.$transaction(async (tx) => {
        // Um salvamento por vez em cada página, para a comparação abaixo valer até a gravação.
        await tx.$queryRaw`SELECT id FROM pages WHERE id = ${pageId} FOR UPDATE`;
        const existing = await tx.block.findFirst({where:{pageId, type:"TEXT"}, orderBy:{order:"asc"}});

        if(!existing){
            await tx.block.create({data:{pageId, type:"TEXT", order: 0, content, editorId}});
            await recordVersion(tx, pageId, member.userId, null, content);
            return {ok: true};
        }
        if(existing.editorId === editorId || existing.updatedAt.toISOString() === version){
            await tx.block.update({where:{id:existing.id}, data:{content, editorId}});
            await recordVersion(tx, pageId, member.userId, existing, content);
            return {ok: true};
        }
        if(!copyOnConflict) return null;

        const copy = await tx.page.create({
            data:{
                title: `${page.title} (cópia de ${session.user?.name ?? "edição"})`,
                icon: page.icon,
                workspaceId: page.workspaceId,
                parentId: page.parentId,
                createdById: member.userId,
                updatedById: member.userId,
                blocks:{create:{type:"TEXT", order: 0, content}},
                versions:{create:{content, authorId: member.userId}},
            },
        });
        return {ok: true, copy};
    });

    if(!result) return Response.json({error:"A página foi alterada em outro lugar"}, {status:409});
    return Response.json(result);
}
