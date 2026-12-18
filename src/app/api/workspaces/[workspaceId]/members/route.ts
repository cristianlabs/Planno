import { after } from "next/server";
import { readBody } from "@/lib/api";
import { appLink } from "@/lib/app-url";
import { auth } from "@/lib/auth";
import { allowAction } from "@/lib/login-attempts";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { hashToken, newToken } from "@/lib/token";
import { inviteSchema } from "@/lib/validations/workspace";

type Ctx = { params: Promise<{ workspaceId: string }> };

const INVITE_VALID_FOR_MS = 7 * 24 * 60 * 60 * 1000;
/** Convites por pessoa a cada hora, somando todos os workspaces. Sem limite, o envio viraria um disparador de spam. */
const MAX_INVITES_PER_HOUR = 30;
const HOUR_MS = 60 * 60 * 1000;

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

    const body = await readBody(req, inviteSchema);
    if (body.error) return body.error;
    const { email, role } = body.data;

    // Já é membro: quem convida vê a lista de membros, então dizer isso não revela nada novo.
    const existing = await prisma.workspaceMember.findFirst({ where: { workspaceId, user: { email } }, select: { id: true } });
    if (existing) return Response.json({ error: "Usuário já é membro" }, { status: 409 });

    if (!(await allowAction(`convites|${session.user.id}`, MAX_INVITES_PER_HOUR, HOUR_MS)))
        return Response.json({ error: "Você enviou muitos convites na última hora. Tente de novo mais tarde." }, { status: 429 });

    // Com ou sem conta, a pessoa recebe um convite e decide se entra. A resposta é igual nos dois casos,
    // para quem convida não descobrir quais e-mails têm conta no Planno.
    const token = newToken();
    const data = { role, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + INVITE_VALID_FOR_MS) };
    const invite = await prisma.invite.upsert({
        where: { workspaceId_email: { workspaceId, email } },
        create: { workspaceId, email, ...data },
        update: data,
        select: { id: true, email: true, role: true },
    });
    const link = appLink(`/convite/${token}`);
    after(() =>
        sendMail({
            to: email,
            subject: `Convite para ${requester.workspace.name} no Litto Planno`,
            text: `Olá!\n\n${session.user?.name ?? "Alguém"} convidou você para o workspace "${requester.workspace.name}" no Litto Planno. Abra o link abaixo para aceitar. Ele vale por 7 dias.\n\n${link}`,
        }).catch((e) => console.error("Falha ao enviar o convite:", e))
    );
    return Response.json({ invite, link }, { status: 201 });
}
