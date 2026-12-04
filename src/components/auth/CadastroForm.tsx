"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { cadastroSchema, type CadastroSchema } from "@/lib/validations/auth";
import { useWorkspaceStore } from "@/stores/workspace";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

export function CadastroForm({ invite }: { invite?: { token: string; email: string } }) {
    const router = useRouter();
    const [serverError, setServerError] = useState("");

    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
    } = useForm<CadastroSchema>({
        resolver: zodResolver(cadastroSchema),
        defaultValues: { email: invite?.email, invite: invite?.token },
    });

    async function onSubmit(data: CadastroSchema) {
        setServerError("");

        const res = await fetch("/api/users", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
        });

        const body = await res.json();
        if (!res.ok) {
            setServerError(body.error ?? "Erro ao criar conta");
            return;
        }

        useWorkspaceStore.getState().setCurrentWorkspace(body.workspaceId);
        await signIn("credentials", {
            email: data.email,
            password: data.password,
            redirect: false,
        });

        router.push("/inicio");
        router.refresh();
    }

    return (
        <form method="post" onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
                label="Nome"
                placeholder="Seu nome"
                error={errors.name?.message}
                {...register("name")}
            />
            <Input
                label="Email"
                type="email"
                placeholder="voce@exemplo.com"
                readOnly={!!invite}
                error={errors.email?.message}
                {...register("email")}
            />
            <Input
                label="Senha"
                type="password"
                placeholder="Mín. 8 caracteres"
                error={errors.password?.message}
                {...register("password")}
            />

            {serverError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
                    {serverError}
                </p>
            )}

            <Button type="submit" loading={isSubmitting} className="mt-1 w-full">
                Criar conta
            </Button>

            <p className="text-center text-sm text-neutral-500">
                Já tem conta?{" "}
                <Link href="/login" className="font-medium text-blue-600 hover:underline">
                    Entrar
                </Link>
            </p>
        </form>
    );
}
