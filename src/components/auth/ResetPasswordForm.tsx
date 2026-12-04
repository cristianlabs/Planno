"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import Link from "next/link";
import { resetPasswordSchema, type ResetPasswordSchema } from "@/lib/validations/auth";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

export function ResetPasswordForm({ token }: { token: string }) {
    const [done, setDone] = useState(false);
    const [serverError, setServerError] = useState("");

    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
    } = useForm<ResetPasswordSchema>({ resolver: zodResolver(resetPasswordSchema), defaultValues: { token } });

    async function onSubmit(data: ResetPasswordSchema) {
        setServerError("");
        const res = await fetch("/api/password-reset", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
        }).catch(() => null);
        if (res?.ok) return setDone(true);
        const body = await res?.json().catch(() => null);
        setServerError(body?.error ?? "Não foi possível trocar a senha. Tente de novo.");
    }

    if (done) {
        return (
            <p role="status" className="text-sm text-neutral-600 dark:text-neutral-400">
                Senha trocada.{" "}
                <Link href="/login" className="font-medium text-blue-600 hover:underline">
                    Entrar
                </Link>
            </p>
        );
    }

    return (
        <form method="post" onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
                label="Nova senha"
                type="password"
                autoComplete="new-password"
                placeholder="Mín. 8 caracteres"
                error={errors.password?.message}
                {...register("password")}
            />

            {serverError && (
                <p role="alert" className="text-sm text-red-600">
                    {serverError}{" "}
                    <Link href="/recuperar-senha" className="font-medium underline">
                        Pedir outro link
                    </Link>
                </p>
            )}

            <Button type="submit" loading={isSubmitting} className="mt-1 w-full">
                Trocar senha
            </Button>
        </form>
    );
}
