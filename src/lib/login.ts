import bcrypt from "bcrypt";
import { allowAttempt, clearAttempts } from "@/lib/login-attempts";
import { prisma } from "@/lib/prisma";
import { checkCode } from "@/lib/two-factor";
import type { LoginSchema } from "@/lib/validations/auth";

/** O que a tela de login precisa saber além de "e-mail ou senha incorretos". */
export type LoginProblem = "too_many_attempts" | "two_factor_required" | "two_factor_wrong" | "two_factor_blocked";

/**
 * Hash de uma senha que ninguém tem, com o mesmo custo das senhas de verdade. Um e-mail sem conta
 * também passa por uma conferência de senha, e a resposta demora o mesmo: o tempo não revela quem tem conta.
 */
let dummyHash: Promise<string> | undefined;
const unknownUserHash = () => (dummyHash ??= bcrypt.hash("conta-que-nao-existe", 12));
// Já começa ao carregar, para o primeiro e-mail sem conta não demorar mais que os outros.
void unknownUserHash();

/** Confere e-mail, senha e, para quem ligou, o código. Sem `user` nem `problem`: e-mail ou senha incorretos. */
export async function checkLogin({ email, password, code }: LoginSchema, address: string, now = new Date()) {
    const refuse = (problem?: LoginProblem) => ({ user: null, problem });
    if (!(await allowAttempt(email, address))) return refuse("too_many_attempts");

    const user = await prisma.user.findUnique({ where: { email }, include: { twoFactor: { select: { confirmedAt: true } } } });
    const passwordOk = await bcrypt.compare(password, user?.password ?? (await unknownUserHash()));
    if (!user || !passwordOk) return refuse();
    await clearAttempts(email, address);

    // Só depois da senha certa, para não revelar quem usa as duas etapas.
    if (user.twoFactor?.confirmedAt) {
        if (!code?.trim()) return refuse("two_factor_required");
        const result = await checkCode(user.id, code, now);
        if (result !== "ok") return refuse(result === "blocked" ? "two_factor_blocked" : "two_factor_wrong");
    }
    return { user, problem: undefined };
}
