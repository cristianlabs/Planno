import { after } from "next/server";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { confirmPassword } from "@/lib/confirm-password";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { transferWorkspaceSchema } from "@/lib/validations/workspace";

type Ctx = { params: Promise<{ workspaceId: string }> };

const refuse = (error: string, status: number) => Response.json({ error }, { status });

/** Passa o workspace para outro membro. Quem era proprietário continua nele, como administrador. */
export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return refuse("Não autorizado", 401);
    const ownerId = session.user.id;

    const { workspaceId } = await params;
    const requester = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: ownerId } },
        select: { role: true, workspace: { select: { name: true } } },
    });
    if (!requester) return refuse("Não encontrado", 404);
    if (requester.role !== "OWNER") return refuse("Só o proprietário pode transferir o workspace", 403);

    const body = await readBody(req, transferWorkspaceSchema);
    if (body.error) return body.error;
    const target = await prisma.workspaceMember.findFirst({
        where: { id: body.data.memberId, workspaceId, role: { in: ["ADMIN", "MEMBER"] } },
        select: { userId: true, user: { select: { name: true, email: true } } },
    });
    if (!target) return refuse("Escolha um administrador ou membro do workspace", 422);
    const denied = await confirmPassword(req, ownerId, body.data.password);
    if (denied) return denied;

    const done = await prisma.$transaction(async (tx) => {
        // Na mesma ordem da exclusão de conta: primeiro a pessoa, depois o workspace.
        const [person] = await tx.$queryRaw<unknown[]>`SELECT 1 FROM users WHERE id = ${target.userId} FOR KEY SHARE`;
        const [workspace] = await tx.$queryRaw<unknown[]>`SELECT 1 FROM workspaces WHERE id = ${workspaceId} AND owner_id = ${ownerId} FOR UPDATE`;
        if (!person || !workspace) return false;
        const { count } = await tx.workspaceMember.updateMany({
            where: { workspaceId, userId: target.userId, role: { in: ["ADMIN", "MEMBER"] } },
            data: { role: "OWNER" },
        });
        if (count === 0) return false;
        await tx.workspaceMember.update({ where: { workspaceId_userId: { workspaceId, userId: ownerId } }, data: { role: "ADMIN" } });
        await tx.workspace.update({ where: { id: workspaceId }, data: { ownerId: target.userId } });
        return true;
    });
    if (!done) return refuse("O workspace mudou enquanto isso. Atualize a página e tente de novo.", 409);

    after(() =>
        sendMail({
            to: target.user.email,
            subject: `Você agora é proprietário do workspace ${requester.workspace.name}`,
            text: `Olá, ${target.user.name}!\n\n${session.user?.name ?? "O proprietário"} passou para você o workspace "${requester.workspace.name}" no Litto Planno. Agora é você quem decide sobre os membros, o resumo semanal e a exclusão dele.`,
        }).catch((e) => console.error("Falha ao avisar da transferência do workspace:", e))
    );
    return Response.json({ ok: true });
}
