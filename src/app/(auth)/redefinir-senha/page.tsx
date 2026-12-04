import { redirect } from "next/navigation";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";

// O endereço contém o código: não o repassa a outros sites.
export const metadata = { title: "Nova senha — Litto Planno", referrer: "no-referrer" as const };

export default async function RedefinirSenhaPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
    const { token } = await searchParams;
    if (typeof token !== "string") redirect("/recuperar-senha");

    return (
        <>
            <h2 className="mb-6 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                Criar nova senha
            </h2>
            <ResetPasswordForm token={token} />
        </>
    );
}
