import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";

export const metadata = { title: "Recuperar senha — Litto Planno" };

export default function RecuperarSenhaPage() {
    return (
        <>
            <h2 className="mb-6 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                Recuperar senha
            </h2>
            <ForgotPasswordForm />
        </>
    );
}
