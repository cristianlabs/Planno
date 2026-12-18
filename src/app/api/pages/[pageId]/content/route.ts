import { PAGE_TOO_LARGE } from "@/lib/limits";
import type { EditorNode } from "@/lib/markdown";
import { withoutOutsideImages } from "@/lib/page-images";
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

/** Um salvamento há menos tempo que isto quer dizer que a pessoa ainda deve estar escrevendo. */
const EDITING_MS = 15_000;

/**
 * Texto da página. Com `?since=` (a versão que a tela tem) e `?editorId=`, responde 204, sem conteúdo,
 * se nada mudou ou se a última mudança foi da própria tela: é o que as páginas abertas perguntam a
 * cada poucos segundos. `editing` é o nome de quem está escrevendo agora.
 */
export async function GET(req: Request, {params}: Ctx){
    const session = await auth();
    if (!session?.user?.id) return  Response.json({error: "Não autorizado"}, {status: 401});
    const {pageId} = await params;
    const {page, member} = await getMember(pageId, session.user.id);
    if(!page || !member) return Response.json({error:"Não encontrado"}, {status: 404});
    const text = {where:{pageId, type:"TEXT"}, orderBy:{order:"asc"}} as const;
    const query = new URL(req.url).searchParams;
    const since = query.get("since");
    if(since !== null){
        const now = await prisma.block.findFirst({...text, select:{updatedAt: true, editorId: true}});
        const same = since === (now?.updatedAt.toISOString() ?? "");
        const own = !!now?.editorId && now.editorId === query.get("editorId");
        if(same || own) return new Response(null, {status: 204});
    }

    const block = await prisma.block.findFirst(text);
    const recent = !!block && Date.now() - block.updatedAt.getTime() < EDITING_MS;
    const last = recent
        ? await prisma.pageVersion.findFirst({
            where:{pageId}, orderBy:[{createdAt:"desc"}, {id:"desc"}], select:{author:{select:{name: true}}},
        })
        : null;

    return Response.json({
        content: block?.content ?? null,
        version: block?.updatedAt.toISOString() ?? null,
        editing: last?.author?.name ?? null,
    });
}

export async function PUT(req: Request, {params}: Ctx){
    const session = await auth();
    if(!session?.user?.id) return Response.json({error:"Não autorizado"}, {status:401});

    const {pageId} = await params;
    const {page, member} = await getMember(pageId, session.user.id);

    if(!page || !member) return Response.json({error:"Não encontrado"}, {status: 404});
    if(member.role === "GUEST") return Response.json({error: "Acesso negado"}, {status: 403});

    const parsed = saveContentSchema.safeParse(await req.json().catch(() => null));
    if(!parsed.success){
        const tooLarge = parsed.error.issues.some((i) => i.message === PAGE_TOO_LARGE);
        return tooLarge
            ? Response.json({error: PAGE_TOO_LARGE}, {status: 413})
            : Response.json({error:"Dados inválidos"}, {status:422});
    }
    const {version, editorId, copyOnConflict} = parsed.data;
    const content = withoutOutsideImages(parsed.data.content as unknown as EditorNode) as unknown as Prisma.InputJsonObject;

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
