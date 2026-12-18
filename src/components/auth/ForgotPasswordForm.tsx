"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import Link from "next/link";
import { forgotPasswordSchema, type ForgotPasswordSchema } from "@/lib/validations/auth";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

export function ForgotPasswordForm() {
    const [sent, setSent] = useState(false);
    const [serverError, setServerError] = useState("");

    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
    } = useForm<ForgotPasswordSchema>({ resolver: zodResolver(forgotPasswordSchema) });

    async function onSubmit(data: ForgotPasswordSchema) {
        setServerError("");
        const res = await fetch("/api/password-reset", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
        }).catch(() => null);
        if (res?.ok) return setSent(true);
        const body = res?.status === 429 ? await res.json().catch(() => null) : null;
        setServerError(body?.error ?? "Não foi possível enviar o pedido. Tente de novo.");
    }

    if (sent) {
        return (
            <p role="status" className="text-sm text-neutral-600 dark:text-neutral-400">
                Se houver uma conta com esse email, o link chega em alguns minutos. Confira também o spam.
            </p>
        );
    }

    return (
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
                label="Email"
                type="email"
                placeholder="voce@exemplo.com"
                error={errors.email?.message}
                {...register("email")}
            />

            {serverError && <p role="alert" className="text-sm text-red-600">{serverError}</p>}

            <Button type="submit" loading={isSubmitting} className="mt-1 w-full">
                Enviar link
            </Button>

            <Link href="/login" className="text-center text-sm font-medium text-blue-600 hover:underline">
                Voltar para o login
            </Link>
        </form>
    );
}
