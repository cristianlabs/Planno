import { LoginForm } from "@/components/auth/LoginForm";

export const metadata = { title: "Entrar — Litto Planno" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ senha?: string; conta?: string; voltar?: string | string[] }> }) {
    const { senha, conta, voltar } = await searchParams;
    return (
        <>
            <h2 className="mb-6 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                Entrar na sua conta
            </h2>
            {(senha === "alterada" || conta === "excluida") && (
                <p role="status" className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700 dark:bg-green-950/30 dark:text-green-400">
                    {conta === "excluida" ? "Sua conta foi excluída." : "Senha alterada. Entre de novo com a senha nova."}
                </p>
            )}
            <LoginForm back={typeof voltar === "string" ? voltar : undefined} />
        </>
    );
}
