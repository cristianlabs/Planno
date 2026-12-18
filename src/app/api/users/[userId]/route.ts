import { after } from "next/server";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { confirmPassword, TOO_MANY } from "@/lib/confirm-password";
import { deleteAccount } from "@/lib/delete-account";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { checkCode } from "@/lib/two-factor";
import { deleteAccountSchema, passwordSchema, updateUserSchema } from "@/lib/validations/auth";
import { Prisma } from "@prisma/client";
import bcrypt from "bcrypt";

export const maxDuration = 60;

type Ctx = { params: Promise<{ userId: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { userId } = await params;
    if (userId !== session.user.id) return Response.json({ error: "Proibido" }, { status: 403 });

    const parsed = await readBody(req, updateUserSchema);
    if (parsed.error) return parsed.error;
    const body = parsed.data;
    const data: Prisma.UserUpdateInput = {};

    if (body.name !== undefined) data.name = body.name;
    if (body.bio !== undefined) data.bio = body.bio ?? null;
    if (body.avatar !== undefined) data.avatar = body.avatar ?? null;
    if (body.avatarColor !== undefined) data.avatarColor = body.avatarColor ?? null;
    if (body.weeklyDigest !== undefined) data.weeklyDigest = body.weeklyDigest;
    if (body.newPassword !== undefined) {
        if (!body.currentPassword) return Response.json({ error: "Senha atual obrigatória" }, { status: 422 });
        const newPassword = passwordSchema.safeParse(body.newPassword);
        if (!newPassword.success) return Response.json({ error: newPassword.error.issues[0].message }, { status: 422 });
        const denied = await confirmPassword(req, userId, body.currentPassword);
        if (denied) return denied;
        data.password = await bcrypt.hash(newPassword.data, 12);
        // Encerra todas as sessões abertas, inclusive esta: a pessoa entra de novo com a senha nova.
        data.sessionVersion = { increment: 1 };
        // As notificações param nos aparelhos e voltam em cada um quando a pessoa entrar nele.
        data.pushSubscriptions = { deleteMany: {} };
    }

    const user = await prisma.user.update({
        where: { id: userId },
        data,
        select: { id: true, name: true, email: true, avatar: true, avatarColor: true, bio: true, weeklyDigest: true },
    });

    return Response.json(user);
}

/** Exclui a própria conta, na hora e para sempre. Pede a senha e, para quem ligou as duas etapas, um código. */
export async function DELETE(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { userId } = await params;
    if (userId !== session.user.id) return Response.json({ error: "Proibido" }, { status: 403 });

    const body = await readBody(req, deleteAccountSchema);
    if (body.error) return body.error;
    const denied = await confirmPassword(req, userId, body.data.password);
    if (denied) return denied;

    const user = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { name: true, email: true, twoFactor: { select: { confirmedAt: true } } },
    });
    if (user.twoFactor?.confirmedAt) {
        if (!body.data.code) return Response.json({ error: "Código obrigatório" }, { status: 422 });
        const result = await checkCode(userId, body.data.code);
        if (result === "blocked") return Response.json({ error: TOO_MANY }, { status: 429 });
        if (result === "wrong") return Response.json({ error: "Código incorreto ou já usado" }, { status: 422 });
    }

    const { shared } = await deleteAccount(userId);
    if (shared.length > 0)
        return Response.json(
            { error: `Você é proprietário de workspaces com outras pessoas: ${shared.join(", ")}. Transfira cada um ou remova os membros antes de excluir a conta.` },
            { status: 409 },
        );

    after(() =>
        sendMail({
            to: user.email,
            subject: "Sua conta no Litto Planno foi excluída",
            text: `Olá, ${user.name}!\n\nSua conta no Litto Planno foi excluída, com os workspaces em que só você participava. O que você escreveu nos workspaces de outras pessoas continua lá, sem ligação com a sua conta.\n\nSe não foi você, avise quem cuida do Planno.`,
        }).catch((e) => console.error("Falha ao avisar da exclusão da conta:", e))
    );
    return Response.json({ ok: true });
}
