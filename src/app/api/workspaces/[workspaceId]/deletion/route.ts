import { after } from "next/server";
import { readBody } from "@/lib/api";
import { appLink } from "@/lib/app-url";
import { auth } from "@/lib/auth";
import { confirmPassword } from "@/lib/confirm-password";
import { DAYS_TO_CANCEL } from "@/lib/delete-workspace";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { confirmPasswordSchema } from "@/lib/validations/auth";

type Ctx = { params: Promise<{ workspaceId: string }> };

const refuse = (error: string, status: number) => Response.json({ error }, { status });

/** Devolve a recusa, ou null se a pessoa é a proprietária. */
async function refuseOthers(workspaceId: string, userId: string) {
    const member = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, select: { role: true } });
    if (!member) return refuse("Não encontrado", 404);
    return member.role === "OWNER" ? null : refuse("Só o proprietário pode excluir o workspace", 403);
}

/** Avisa todos os membros por e-mail: quem perde o conteúdo não é só quem pediu. */
function tellMembers(workspaceId: string, subject: (name: string) => string, text: (name: string) => string) {
    after(async () => {
        const workspace = await prisma.workspace.findUnique({
            where: { id: workspaceId },
            select: { name: true, members: { select: { user: { select: { name: true, email: true } } } } },
        });
        for (const { user } of workspace?.members ?? [])
            await sendMail({ to: user.email, subject: subject(workspace!.name), text: `Olá, ${user.name}!\n\n${text(workspace!.name)}` })
                .catch((e) => console.error("Falha ao avisar da exclusão do workspace:", e));
    });
}

/** Marca o workspace para ser apagado. Até a data, tudo continua funcionando e dá para desistir. */
export async function POST(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return refuse("Não autorizado", 401);
    const { workspaceId } = await params;
    const refused = await refuseOthers(workspaceId, session.user.id);
    if (refused) return refused;

    const body = await readBody(req, confirmPasswordSchema);
    if (body.error) return body.error;
    const denied = await confirmPassword(req, session.user.id, body.data.password);
    if (denied) return denied;

    const deleteAt = new Date(Date.now() + DAYS_TO_CANCEL * 24 * 60 * 60 * 1000);
    // Pedir de novo não adia a data que os membros já receberam.
    const { count } = await prisma.workspace.updateMany({ where: { id: workspaceId, ownerId: session.user.id, deleteAt: null }, data: { deleteAt } });
    if (count === 0) return refuse("Este workspace já está marcado para exclusão", 409);

    const day = deleteAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
    tellMembers(
        workspaceId,
        (name) => `O workspace ${name} será excluído em ${day}`,
        (name) => `${session.user?.name ?? "O proprietário"} pediu a exclusão do workspace "${name}" no Litto Planno. Em ${day}, as páginas, os quadros, os eventos e os anexos dele serão apagados para sempre.\n\nAté lá, tudo continua funcionando. Se precisar de algo, guarde uma cópia antes: ${appLink("/inicio")}\n\nO proprietário pode desistir em Configurações, na aba Workspace.`,
    );
    return Response.json({ deleteAt });
}

/** Desiste da exclusão. */
export async function DELETE(_req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return refuse("Não autorizado", 401);
    const { workspaceId } = await params;
    const refused = await refuseOthers(workspaceId, session.user.id);
    if (refused) return refused;

    const { count } = await prisma.workspace.updateMany({ where: { id: workspaceId, deleteAt: { not: null } }, data: { deleteAt: null } });
    if (count > 0)
        tellMembers(
            workspaceId,
            (name) => `O workspace ${name} não será mais excluído`,
            (name) => `A exclusão do workspace "${name}" no Litto Planno foi cancelada. Nada foi apagado.`,
        );
    return Response.json({ ok: true });
}
