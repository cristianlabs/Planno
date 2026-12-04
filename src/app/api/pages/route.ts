import {auth} from "@/lib/auth";
import {prisma} from "@/lib/prisma";
import {createPageSchema} from "@/lib/validations/page";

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
    return Response.json(pages.map(({favorites, ...page}) => ({...page, favorite: favorites.length > 0})));
}

export async function POST(req: Request){
    const session = await auth();
    if(!session?.user?.id){
        return Response.json({error:"Não autorizado"},{status: 401});
    }
    const body = await req.json();
    const result = createPageSchema.safeParse(body);
    if(!result.success){
        return Response.json({errors: result.error.flatten().fieldErrors},{status: 422});
    }
    
    const {title, icon, workspaceId, parentId} = result.data;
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