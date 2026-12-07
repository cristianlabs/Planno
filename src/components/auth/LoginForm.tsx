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

export function LoginForm({ back }: { back?: string }) {
    const router = useRouter();
    // Volta para onde a pessoa estava, como a página de um convite. Só caminhos deste site.
    const next = back?.startsWith("/") && !back.startsWith("//") && !back.startsWith("/\\") ? back : "/inicio";
    const [serverError, setServerError] = useState("");

    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
    } = useForm<LoginSchema>({ resolver: zodResolver(loginSchema) });

    async function onSubmit(data: LoginSchema) {
        setServerError("");
        const res = await signIn("credentials", {
            email: data.email,
            password: data.password,
            redirect: false,
        });

        if (res?.error) {
            setServerError(
                res.code === "too_many_attempts"
                    ? "Muitas tentativas. Aguarde 15 minutos ou redefina sua senha."
                    : "Email ou senha incorretos"
            );
            return;
        }

        router.push(next);
        router.refresh();
    }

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
