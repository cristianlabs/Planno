import { CadastroForm } from "@/components/auth/CadastroForm";

export const metadata = { title: "Criar conta — Litto Planno" };

export default function CadastroPage() {
    return (
        <>
            <h2 className="mb-6 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                Criar sua conta
            </h2>
            <CadastroForm />
        </>
    );
}
