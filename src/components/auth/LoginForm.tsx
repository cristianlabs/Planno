"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { loginSchema, type LoginSchema } from "@/lib/validations/auth";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

const PROBLEMS: Record<string, string> = {
    too_many_attempts: "Muitas tentativas. Aguarde 15 minutos ou redefina sua senha.",
    two_factor_wrong: "Código incorreto ou já usado. Tente o próximo código.",
    two_factor_blocked: "Muitos códigos errados. Aguarde 15 minutos e tente de novo.",
};

export function LoginForm({ back }: { back?: string }) {
    const router = useRouter();
    // Volta para onde a pessoa estava, como a página de um convite. Só caminhos deste site.
    const next = back?.startsWith("/") && !back.startsWith("//") && !back.startsWith("/\\") ? back : "/inicio";
    const [serverError, setServerError] = useState("");
    /** Senha certa, falta o código: do aplicativo ou, sem o celular, de recuperação. */
    const [codeStep, setCodeStep] = useState<"app" | "recovery" | null>(null);

    const {
        register,
        handleSubmit,
        setValue,
        formState: { errors, isSubmitting },
    } = useForm<LoginSchema>({ resolver: zodResolver(loginSchema) });

    async function onSubmit(data: LoginSchema) {
        setServerError("");
        const res = await signIn("credentials", {
            email: data.email,
            password: data.password,
            ...(codeStep && { code: data.code }),
            redirect: false,
        });

        if (res?.error) {
            if (res.code === "two_factor_required") {
                // Quem já estava na tela do código mandou o campo vazio.
                if (codeStep) setServerError("Digite o código.");
                else setCodeStep("app");
                return;
            }
            setValue("code", "");
            setServerError(PROBLEMS[res.code ?? ""] ?? "Email ou senha incorretos");
            return;
        }

        router.push(next);
        router.refresh();
    }

    function changeStep(step: typeof codeStep) {
        setServerError("");
        setValue("code", "");
        if (!step) setValue("password", "");
        setCodeStep(step);
    }

    if (codeStep)
        return (
            <form method="post" onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
                <Input
                    key={codeStep}
                    autoFocus
                    label={codeStep === "app" ? "Código do aplicativo autenticador" : "Código de recuperação"}
                    placeholder={codeStep === "app" ? "000000" : "xxxx-xxxx-xxxx-xxxx"}
                    inputMode={codeStep === "app" ? "numeric" : "text"}
                    autoComplete={codeStep === "app" ? "one-time-code" : "off"}
                    autoCapitalize="none"
                    error={errors.code?.message}
                    {...register("code")}
                />
                {serverError && (
                    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
                        {serverError}
                    </p>
                )}
                <Button type="submit" loading={isSubmitting} className="w-full">
                    Confirmar
                </Button>
                <button type="button" onClick={() => changeStep(codeStep === "app" ? "recovery" : "app")} className="text-sm text-blue-600 hover:underline">
                    {codeStep === "app" ? "Estou sem o celular: usar um código de recuperação" : "Usar o código do aplicativo"}
                </button>
                <button type="button" onClick={() => changeStep(null)} className="text-sm text-neutral-500 hover:underline">
                    Voltar
                </button>
            </form>
        );

    return (
        <form method="post" onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
                label="Email"
                type="email"
                placeholder="voce@exemplo.com"
                error={errors.email?.message}
                {...register("email")}
            />
            <Input
                label="Senha"
                type="password"
                placeholder="••••••••"
                error={errors.password?.message}
                {...register("password")}
            />
            <Link href="/recuperar-senha" className="-mt-2 self-end text-sm text-blue-600 hover:underline">
                Esqueci minha senha
            </Link>

            {serverError && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
                    {serverError}
                </p>
            )}

            <Button type="submit" loading={isSubmitting} className="mt-1 w-full">
                Entrar
            </Button>

            <p className="text-center text-sm text-neutral-500">
                Não tem conta? Peça um convite a alguém do seu workspace.
            </p>
        </form>
    );
}
