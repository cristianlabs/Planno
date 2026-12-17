import { after } from "next/server";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { confirmPassword, TOO_MANY } from "@/lib/confirm-password";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { totpUri } from "@/lib/totp";
import { checkCode, confirmTwoFactor, startTwoFactor } from "@/lib/two-factor";
import { changeTwoFactorSchema, confirmTwoFactorSchema, startTwoFactorSchema } from "@/lib/validations/auth";

const refuse = (error: string, status: number) => Response.json({ error }, { status });

/** Se não foi a própria pessoa, o e-mail é como ela fica sabendo. */
function notify(userId: string, on: boolean) {
    after(async () => {
        try {
            const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
            if (!user) return;
            await sendMail({
                to: user.email,
                subject: `Login em duas etapas ${on ? "ligado" : "desligado"}`,
                text: `Olá, ${user.name}!\n\nO login em duas etapas da sua conta no Litto Planno foi ${on ? "ligado" : "desligado"}.\n\nSe não foi você, troque sua senha agora e avise quem cuida do Planno.`,
            });
        } catch (e) {
            console.error("Falha ao avisar da mudança no login em duas etapas:", e);
        }
    });
}

/** Começa a ativação: confere a senha e devolve o segredo para o aplicativo autenticador. */
export async function POST(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return refuse("Não autorizado", 401);
    const body = await readBody(req, startTwoFactorSchema);
    if (body.error) return body.error;

    const userId = session.user.id;
    const denied = await confirmPassword(req, userId, body.data.password);
    if (denied) return denied;
    const secret = await startTwoFactor(userId);
    if (!secret) return refuse("O login em duas etapas já está ligado", 409);
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    return Response.json({ secret, uri: totpUri(secret, email) });
}

/** Termina a ativação com o primeiro código do aplicativo. Devolve os códigos de recuperação. */
export async function PUT(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return refuse("Não autorizado", 401);
    const body = await readBody(req, confirmTwoFactorSchema);
    if (body.error) return body.error;

    const result = await confirmTwoFactor(session.user.id, body.data.code);
    if (result === "blocked") return refuse(TOO_MANY, 429);
    if (result === "wrong") return refuse("Código incorreto. Confira se a hora do celular está certa e tente o próximo código.", 422);
    notify(session.user.id, true);
    return Response.json({ recoveryCodes: result });
}

/** Desliga. Pede a senha e um código, para uma sessão esquecida aberta não bastar. */
export async function DELETE(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return refuse("Não autorizado", 401);
    const body = await readBody(req, changeTwoFactorSchema);
    if (body.error) return body.error;

    const userId = session.user.id;
    const denied = await confirmPassword(req, userId, body.data.password);
    if (denied) return denied;
    const result = await checkCode(userId, body.data.code);
    if (result !== "ok") return result === "blocked" ? refuse(TOO_MANY, 429) : refuse("Código incorreto ou já usado", 422);
    await prisma.twoFactor.deleteMany({ where: { userId } });
    notify(userId, false);
    return Response.json({ ok: true });
}
