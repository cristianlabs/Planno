"use client";

import { useState } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

interface Props {
    userId: string;
    twoFactor: boolean;
    /** Workspaces em que a pessoa é proprietária. */
    owned: { id: string; name: string; memberCount: number }[];
}

/** Exclusão da conta, no fim da aba Segurança do Perfil. Mostra antes o que vai junto. */
export function DeleteAccountCard({ userId, twoFactor, owned }: Props) {
    const [open, setOpen] = useState(false);
    const [password, setPassword] = useState("");
    const [code, setCode] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    const shared = owned.filter((w) => w.memberCount > 1);
    const alone = owned.filter((w) => w.memberCount <= 1);

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        setBusy(true);
        setError("");
        const res = await fetch(`/api/users/${userId}`, {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password, ...(twoFactor && { code }) }),
        }).catch(() => null);
        if (res?.ok) return signOut({ callbackUrl: "/login?conta=excluida" });
        const data = await res?.json().catch(() => null);
        setError(data?.error ?? "Não foi possível excluir a conta. Tente de novo.");
        setBusy(false);
    }

    return (
        <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <h3 className="mb-1 font-semibold text-neutral-800 dark:text-neutral-200">Excluir conta</h3>
            <p className="mb-4 text-sm text-neutral-500">
                Apaga seus dados e seu acesso, na hora e para sempre. O que você escreveu nos workspaces de outras pessoas continua lá, como “Conta excluída”.
            </p>

            {!open && <Button variant="outline" onClick={() => setOpen(true)} className="text-red-600 dark:text-red-400">Excluir minha conta</Button>}

            {open && shared.length > 0 && (
                <div className="flex flex-col gap-3 text-sm text-neutral-700 dark:text-neutral-300">
                    <p>Você é proprietário de workspaces com outras pessoas. Antes de excluir a conta, transfira cada um ou remova os membros dele:</p>
                    <ul className="list-disc pl-5">{shared.map((w) => <li key={w.id}>{w.name}</li>)}</ul>
                    <p>
                        Isso fica em <Link href="/configuracoes?aba=workspace" className="text-blue-600 hover:underline">Configurações</Link>. Escolha antes o workspace no alto da barra lateral.
                    </p>
                    <div><Button variant="ghost" onClick={() => setOpen(false)}>Fechar</Button></div>
                </div>
            )}

            {open && shared.length === 0 && (
                <form onSubmit={submit} className="flex max-w-sm flex-col gap-4">
                    {alone.length > 0 && (
                        <div className="text-sm text-neutral-700 dark:text-neutral-300">
                            <p>Estes workspaces, em que só você participa, serão apagados junto, com tudo dentro:</p>
                            <ul className="mt-1 list-disc pl-5">{alone.map((w) => <li key={w.id}>{w.name}</li>)}</ul>
                        </div>
                    )}
                    <Input label="Sua senha" id="delete-account-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                    {twoFactor && (
                        <Input label="Código do aplicativo ou de recuperação" id="delete-account-code" autoComplete="one-time-code" autoCapitalize="none" required value={code} onChange={(e) => setCode(e.target.value)} />
                    )}
                    {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
                    <div className="flex gap-2">
                        <Button type="submit" variant="danger" loading={busy}>Excluir para sempre</Button>
                        <Button type="button" variant="ghost" onClick={() => { setOpen(false); setPassword(""); setCode(""); setError(""); }}>Cancelar</Button>
                    </div>
                </form>
            )}
        </div>
    );
}
