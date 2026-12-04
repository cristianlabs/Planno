import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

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

    const text = await req.text();
    if (!text) return Response.json({error: "Body vazio"}, {status:422});

    const {content} = JSON.parse(text);
    const existing = await prisma.block.findFirst({where:{pageId, type: "TEXT"}});

    if(existing){
        await prisma.block.update({where:{id:existing.id}, data:{content}})
    } else{
        await prisma.block.create({data:{pageId, type:"TEXT", order: 0, content}});
    }

    return Response.json({ok: true});
}
