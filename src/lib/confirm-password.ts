import bcrypt from "bcrypt";
import { allowAttempt, clearAttempts, clientAddress } from "@/lib/login-attempts";
import { prisma } from "@/lib/prisma";

export const TOO_MANY = "Muitas tentativas. Aguarde 15 minutos e tente de novo.";

/** Confere a senha de quem já entrou, antes de uma mudança de segurança. Devolve a recusa, ou null se está certa. */
export async function confirmPassword(req: Request, userId: string, password: string) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, password: true } });
    if (!user) return Response.json({ error: "Usuário não encontrado" }, { status: 404 });
    const address = clientAddress(req.headers);
    if (!(await allowAttempt(user.email, address))) return Response.json({ error: TOO_MANY }, { status: 429 });
    if (!(await bcrypt.compare(password, user.password)))
        return Response.json({ error: "Senha atual incorreta" }, { status: 422 });
    await clearAttempts(user.email, address);
    return null;
}
