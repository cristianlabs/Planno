"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";

/** Aparelhos conectados, na aba Segurança do Perfil. Desconecta os outros, e este continua. */
export function SessionsCard({ userId }: { userId: string }) {
    const [others, setOthers] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");

    useEffect(() => {
        fetch(`/api/users/${userId}/sessions`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => setOthers(typeof data?.others === "number" ? data.others : null))
            .catch(() => {});
    }, [userId]);

    async function endOthers() {
        setBusy(true);
        setError("");
        const res = await fetch(`/api/users/${userId}/sessions`, { method: "DELETE" }).catch(() => null);
        setBusy(false);
        if (!res?.ok) return setError("Não foi possível desconectar os outros aparelhos. Tente de novo.");
        const { ended } = await res.json();
        setOthers(0);
        setMessage(ended === 1 ? "1 aparelho foi desconectado." : `${ended} aparelhos foram desconectados.`);
    }

    return (
        <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <h3 className="mb-1 font-semibold text-neutral-800 dark:text-neutral-200">Aparelhos conectados</h3>
            <p className="mb-4 text-sm text-neutral-500">
                {others === null
                    ? "Se você entrou em um computador que não é seu, ou perdeu um aparelho, desconecte os outros aqui."
                    : others === 0
                        ? "Você só está conectado neste aparelho."
                        : `Além deste, você está conectado em ${others === 1 ? "1 outro aparelho" : `${others} outros aparelhos`}. Se não reconhece algum, desconecte e troque a senha.`}
            </p>
            {message && <p role="status" className="mb-3 text-sm text-green-700 dark:text-green-400">{message}</p>}
            {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
            {others !== 0 && (
                <Button variant="outline" onClick={endOthers} loading={busy}>Sair dos outros aparelhos</Button>
            )}
        </div>
    );
}
