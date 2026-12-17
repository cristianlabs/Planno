import {createHash} from "node:crypto";
import {readBody} from "@/lib/api";
import {auth} from "@/lib/auth";
import {prisma} from "@/lib/prisma";
import {createPageSchema} from "@/lib/validations/page";

/**
 * Páginas do workspace. A versão da lista vai no cabeçalho X-List-Version; com `?since=` igual a ela,
 * responde 204, sem conteúdo: é o que a barra lateral pergunta a cada poucos segundos.
 */
export async function GET(req: Request) {
    const session = await auth();
    if (!session?.user?.id){
        return Response.json({error:"Não autorizado"},{status: 401});
    }
    const{searchParams} = new URL(req.url);
    const workspaceId = searchParams.get("workspaceId");

    if(!workspaceId){
        return Response.json({error:"workspaceId é obrigatório"},{status: 400});
    }
    const member = await prisma.workspaceMember.findUnique({
        where:{workspaceId_userId: {workspaceId, userId: session.user.id}},
    });
    if(!member){
        return Response.json({error:"Acesso negado"},{status: 401});
    }
    const pages = await prisma.page.findMany({
        where:{workspaceId},
        select:{id:true, title:true, icon:true, favorites:{where:{userId: session.user.id}}, archived:true, deleted:true, parentId:true, createdAt:true, updatedAt:true,_count:{select:{children:true, blocks:true}}},
        orderBy:{createdAt:"desc"},
    });
    const list = pages.map(({favorites, ...page}) => ({...page, favorite: favorites.length > 0}));
    const version = createHash("sha256").update(JSON.stringify(list)).digest("base64url");
    if(searchParams.get("since") === version) return new Response(null, {status: 204});
    return Response.json(list, {headers: {"X-List-Version": version}});
}

export async function POST(req: Request){
    const session = await auth();
    if(!session?.user?.id){
        return Response.json({error:"Não autorizado"},{status: 401});
    }
    const body = await readBody(req, createPageSchema);
    if(body.error) return body.error;
    const {title, icon, workspaceId, parentId} = body.data;
    const member = await prisma.workspaceMember.findUnique({
        where:{workspaceId_userId: {workspaceId, userId: session.user.id}},
    });
    if(!member || member.role === "GUEST"){
        return Response.json({error:"Acesso negado"},{status: 403});
    }
    if(parentId){
        const parent = await prisma.page.findUnique({where:{id: parentId, workspaceId}});
        if(!parent) return Response.json({error:"Página-mãe não encontrada"},{status: 404});
    }
    const page = await prisma.page.create({
        data:{
            title,
            icon,
            workspaceId,
            parentId,
            createdById: session.user.id,
            updatedById: session.user.id,
        },
    });
    return Response.json(page,{status: 201});
}