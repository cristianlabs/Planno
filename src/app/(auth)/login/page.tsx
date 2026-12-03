import { LoginForm } from "@/components/auth/LoginForm";

export const metadata = { title: "Entrar — TaskFlow" };

export default function LoginPage() {
    return (
        <>
            <h2 className="mb-6 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                Entrar na sua conta
            </h2>
            <LoginForm />
        </>
    );
}
