import bcrypt from "bcrypt";
import { after } from "next/server";
import { appLink } from "@/lib/app-url";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { hashToken, newToken } from "@/lib/token";
import { forgotPasswordSchema, resetPasswordSchema } from "@/lib/validations/auth";

const VALID_FOR_MS = 60 * 60 * 1000;
const MIN_INTERVAL_MS = 60 * 1000;

async function sendResetLink(email: string) {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true } });
    if (!user) return;

    const recent = await prisma.passwordReset.findFirst({
        where: { userId: user.id, createdAt: { gt: new Date(Date.now() - MIN_INTERVAL_MS) } },
    });
    if (recent) return;

    const token = newToken();
    await prisma.passwordReset.create({
        data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + VALID_FOR_MS) },
    });

    // O endereço vem da configuração, e não do pedido, para ninguém forjar o link.
    const link = appLink(`/redefinir-senha?token=${token}`);
    await sendMail({
        to: email,
        subject: "Redefinir sua senha",
        text: `Olá, ${user.name}!\n\nPara criar uma nova senha, abra o link abaixo. Ele vale por 1 hora.\n\n${link}\n\nSe você não pediu isso, ignore este e-mail. Sua senha continua a mesma.`,
    });
}

/** Pede o link. A resposta é igual para qualquer e-mail, para não revelar quem tem conta. */
export async function POST(req: Request) {
    const body = forgotPasswordSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return Response.json({ error: "Email inválido" }, { status: 422 });

    // Depois da resposta, para o tempo de espera também ser igual.
    after(() => sendResetLink(body.data.email).catch((e) => console.error("Falha ao enviar o link de senha:", e)));
    return Response.json({ ok: true });
}

/** Troca a senha usando o código recebido por e-mail. */
export async function PUT(req: Request) {
    const body = resetPasswordSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return Response.json({ error: body.error.issues[0].message }, { status: 422 });

    const valid = { tokenHash: hashToken(body.data.token), expiresAt: { gt: new Date() } };
    const reset = await prisma.passwordReset.findFirst({ where: valid });
    const password = reset && (await bcrypt.hash(body.data.password, 12));

    const changed = reset && password && await prisma.$transaction(async (tx) => {
        // Apagar primeiro garante que o código só sirva uma vez.
        const { count } = await tx.passwordReset.deleteMany({ where: valid });
        if (count === 0) return false;
        // Quem abriu sessão com a senha antiga, talvez sem a pessoa saber, é desconectado.
        const user = await tx.user.update({
            where: { id: reset.userId },
            data: { password, sessionVersion: { increment: 1 } },
        });
        // Os aparelhos com notificações também saem: um deles pode ser de quem tinha a senha.
        await tx.pushSubscription.deleteMany({ where: { userId: reset.userId } });
        // Quem estava bloqueado por errar a senha já pode entrar com a nova.
        await tx.loginAttempt.deleteMany({ where: { key: { startsWith: `${user.email}|` } } });
        await tx.passwordReset.deleteMany({ where: { userId: reset.userId } });
        return true;
    });

    if (!changed) return Response.json({ error: "Este link expirou ou já foi usado. Peça um novo." }, { status: 400 });
    return Response.json({ ok: true });
}
