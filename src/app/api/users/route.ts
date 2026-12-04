import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/token";
import { cadastroSchema } from "@/lib/validations/auth";
import bcrypt from "bcrypt";

export async function POST(req: Request){
    const body = await req.json();
    const result = cadastroSchema.safeParse(body);

    if(!result.success){
        return Response.json({errors: result.error.flatten().fieldErrors}, {status: 422});
    }

    const {name, email, password, invite: token} = result.data;

    const existing = await prisma.user.findUnique({where: {email}});
    if(existing){
        return Response.json({error:"Email já cadastrado"}, {status: 409});
    }

    // O convite só vale para o e-mail que o recebeu.
    const inviteFilter = {tokenHash: hashToken(token ?? ""), email, expiresAt: {gt: new Date()}};
    const invite = token ? await prisma.invite.findFirst({where: inviteFilter}) : null;
    if(token && !invite){
        return Response.json({error:"Este convite expirou ou foi cancelado. Peça um novo."}, {status: 400});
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
    if(invite){
        await prisma.$transaction([
            prisma.workspaceMember.create({data: {workspaceId: invite.workspaceId, userId: user.id, role: invite.role}}),
            prisma.invite.delete({where: {id: invite.id}}),
        ]);
    }
    return Response.json({user, workspaceId: invite?.workspaceId ?? workspace.id}, {status:201});
}