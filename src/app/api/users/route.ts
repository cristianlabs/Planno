import { prisma } from "@/lib/prisma";
import { cadastroSchema } from "@/lib/validations/auth";
import bcrypt from "bcrypt";

export async function POST(req: Request){
    const body = await req.json();
    const result = cadastroSchema.safeParse(body);

    if(!result.success){
        return Response.json({errors: result.error.flatten().fieldErrors}, {status: 422});
    }

    const {name, email, password} = result.data;

    const existing = await prisma.user.findUnique({where: {email}});
    if(existing){
        return Response.json({error:"Email já cadastrado"}, {status: 409});
    }

    const hashed = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
        data: { name, email, password: hashed },
        select: { id: true, name: true, email: true, createdAt: true },
    });
    const workspace = await prisma.workspace.create({
        data:{
            name: `Workspace de ${name}`,
            ownerId: user.id,
            members:{
                create:{userId: user.id, role:"OWNER"},
            },
        },
    });
    return Response.json({user, workspaceId: workspace.id}, {status:201});
}