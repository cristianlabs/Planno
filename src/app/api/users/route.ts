import { Prisma } from "@prisma/client";
import { readBody } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/token";
import { cadastroSchema } from "@/lib/validations/auth";
import bcrypt from "bcrypt";

const EMAIL_TAKEN = () => Response.json({ error: "Email já cadastrado" }, { status: 409 });
const INVITE_GONE = () =>
    Response.json({ error: "Este convite expirou ou foi cancelado. Peça um novo." }, { status: 400 });

const INVITE_ONLY = () =>
    Response.json({ error: "O cadastro no Planno é só por convite. Peça um a alguém do seu workspace." }, { status: 403 });

/** Lançado dentro da transação para desfazer a conta já criada. */
class InviteGone extends Error {}

export async function POST(req: Request){
    const body = await readBody(req, cadastroSchema);
    if (body.error) return body.error;
    const {name, email, password, invite: token} = body.data;

    // Cadastro só por convite, e o convite só vale para o e-mail que o recebeu. A única exceção é a
    // primeira conta de um banco vazio, para dar para começar uma instalação nova.
    const inviteFilter = {tokenHash: hashToken(token ?? ""), email, expiresAt: {gt: new Date()}};
    const invite = token ? await prisma.invite.findFirst({where: inviteFilter}) : null;
    if (token && !invite) return INVITE_GONE();
    if (!invite && (await prisma.user.count({take: 1})) > 0) return INVITE_ONLY();

    // Só depois do convite: sem ele, esta resposta revelaria quais e-mails têm conta.
    if (await prisma.user.findUnique({where: {email}, select: {id: true}})) return EMAIL_TAKEN();

    const hashed = await bcrypt.hash(password, 12);

    // Conta, workspace pessoal e entrada pelo convite juntos: ou tudo é criado, ou nada.
    try {
        const result = await prisma.$transaction(async (tx) => {
            const user = await tx.user.create({
                data: { name, email, password: hashed },
                select: { id: true, name: true, email: true, createdAt: true },
            });
            const workspace = await tx.workspace.create({
                data: {
                    name: `Workspace de ${name}`,
                    ownerId: user.id,
                    members: { create: { userId: user.id, role: "OWNER" } },
                },
            });
            if (invite) {
                // Se o convite foi cancelado ou usado no meio do caminho, a conta não é criada.
                const { count } = await tx.invite.deleteMany({ where: { id: invite.id } });
                if (count === 0) throw new InviteGone();
                await tx.workspaceMember.create({
                    data: { workspaceId: invite.workspaceId, userId: user.id, role: invite.role },
                });
            }
            return { user, workspaceId: invite?.workspaceId ?? workspace.id };
        });
        return Response.json(result, { status: 201 });
    } catch (e) {
        if (e instanceof InviteGone) return INVITE_GONE();
        // Dois cadastros com o mesmo e-mail ao mesmo tempo: o segundo esbarra no e-mail único.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return EMAIL_TAKEN();
        throw e;
    }
}
