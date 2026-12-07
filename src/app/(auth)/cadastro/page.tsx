import Link from "next/link";
import { CadastroForm } from "@/components/auth/CadastroForm";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/token";

// O endereço pode conter o código de um convite: não o repassa a outros sites.
export const metadata = { title: "Criar conta — Litto Planno", referrer: "no-referrer" as const };

export default async function CadastroPage({ searchParams }: { searchParams: Promise<{ convite?: string | string[] }> }) {
    const { convite } = await searchParams;
    const token = typeof convite === "string" ? convite : null;
    const invite = token && await prisma.invite.findFirst({
        where: { tokenHash: hashToken(token), expiresAt: { gt: new Date() } },
        select: { email: true, workspace: { select: { name: true } } },
    });

    // Cadastro só por convite. A exceção é a primeira conta de um banco vazio.
    const firstAccount = !invite && (await prisma.user.count({ take: 1 })) === 0;

    return (
        <>
            <h2 className="mb-6 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                Criar sua conta
            </h2>
            {invite && (
                <p className="mb-4 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                    Você foi convidado para o workspace &quot;{invite.workspace.name}&quot;.
                </p>
            )}
            {invite || firstAccount ? (
                <CadastroForm invite={token && invite ? { token, email: invite.email } : undefined} />
            ) : (
                <>
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                        {token
                            ? "Este convite expirou, já foi usado ou foi cancelado. Peça um novo a quem convidou você."
                            : "O cadastro no Planno é só por convite. Peça um a alguém do seu workspace e use o link que chegar por e-mail."}
                    </p>
                    <Link href="/login" className="mt-4 block text-sm font-medium text-blue-600 hover:underline">
                        Já tenho conta: entrar
                    </Link>
                </>
            )}
        </>
    );
}
