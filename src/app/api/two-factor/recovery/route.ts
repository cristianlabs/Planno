import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { confirmPassword, TOO_MANY } from "@/lib/confirm-password";
import { checkCode, renewRecoveryCodes } from "@/lib/two-factor";
import { changeTwoFactorSchema } from "@/lib/validations/auth";

/** Gera códigos de recuperação novos. Os anteriores deixam de valer. */
export async function POST(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });
    const body = await readBody(req, changeTwoFactorSchema);
    if (body.error) return body.error;

    const userId = session.user.id;
    const denied = await confirmPassword(req, userId, body.data.password);
    if (denied) return denied;
    const result = await checkCode(userId, body.data.code);
    if (result === "blocked") return Response.json({ error: TOO_MANY }, { status: 429 });
    if (result === "wrong") return Response.json({ error: "Código incorreto ou já usado" }, { status: 422 });
    return Response.json({ recoveryCodes: await renewRecoveryCodes(userId) });
}
