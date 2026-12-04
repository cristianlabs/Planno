import { after } from "next/server";
import { auth } from "@/lib/auth";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { hashToken, newToken } from "@/lib/token";
import { emailSchema } from "@/lib/validations/auth";
import { assignableRoleSchema } from "@/lib/validations/workspace";

type Ctx = { params: Promise<{ workspaceId: string }> };

const INVITE_VALID_FOR_MS = 7 * 24 * 60 * 60 * 1000;

export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { workspaceId } = await params;
    const requester = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: session.user.id } },
        include: { workspace: { select: { name: true } } },
    });
    if (!requester) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (requester.role !== "OWNER" && requester.role !== "ADMIN")
        return Response.json({ error: "Sem permissão" }, { status: 403 });

    const { email: requestedEmail, role: requestedRole = "MEMBER" } = await req.json();
    const parsedEmail = emailSchema.safeParse(requestedEmail);
    if (!parsedEmail.success) return Response.json({ error: "E-mail inválido" }, { status: 422 });
    const email = parsedEmail.data;
    const role = assignableRoleSchema.safeParse(requestedRole);
    if (!role.success) return Response.json({ error: "Papel inválido" }, { status: 422 });

    const targetUser = await prisma.user.findUnique({
        where: { email },
        select: { id: true, name: true, email: true, avatar: true },
    });

    if (!targetUser) {
        const token = newToken();
        const data = { role: role.data, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + INVITE_VALID_FOR_MS) };
        const invite = await prisma.invite.upsert({
            where: { workspaceId_email: { workspaceId, email } },
            create: { workspaceId, email, ...data },
            update: data,
            select: { id: true, email: true, role: true },
        });
        const link = new URL(`/cadastro?convite=${token}`, process.env.APP_URL || "http://localhost:3000").href;
        after(() =>
            sendMail({
                to: email,
                subject: `Convite para ${requester.workspace.name} no Litto Planno`,
                text: `Olá!\n\n${session.user?.name ?? "Alguém"} convidou você para o workspace "${requester.workspace.name}" no Litto Planno. Para entrar, crie sua conta pelo link abaixo. Ele vale por 7 dias.\n\n${link}`,
            }).catch((e) => console.error("Falha ao enviar o convite:", e))
        );
        return Response.json({ invite, link }, { status: 201 });
    }

    const existing = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: targetUser.id } },
    });
    if (existing) return Response.json({ error: "Usuário já é membro" }, { status: 409 });

    const member = await prisma.workspaceMember.create({
        data: { workspaceId, userId: targetUser.id, role: role.data },
        include: { user: { select: { id: true, name: true, email: true, avatar: true } } },
    });

    await prisma.invite.deleteMany({ where: { workspaceId, email } });

    return Response.json({
        id: member.id,
        role: member.role,
        joinedAt: member.joinedAt.toISOString(),
        user: member.user,
    }, { status: 201 });
}
