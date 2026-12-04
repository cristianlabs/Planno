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

    return (
        <>
            <h2 className="mb-6 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                Criar sua conta
            </h2>
            {token && (
                <p className="mb-4 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                    {invite
                        ? `Você foi convidado para o workspace "${invite.workspace.name}".`
                        : "Este convite expirou ou foi cancelado. Você ainda pode criar uma conta."}
                </p>
            )}
            <CadastroForm invite={token && invite ? { token, email: invite.email } : undefined} />
        </>
    );
}
