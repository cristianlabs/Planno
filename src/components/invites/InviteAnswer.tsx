"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";

/** Botões de aceitar e recusar um convite. Depois de responder, vai para o Início. */
export function InviteAnswer({ inviteId, compact = false }: { inviteId: string; compact?: boolean }) {
    const router = useRouter();
    const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
    const [error, setError] = useState("");

    async function answer(action: "accept" | "decline") {
        setBusy(action);
        setError("");
        const res = await fetch(`/api/invites/${inviteId}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
        }).catch(() => null);
        if (!res?.ok) {
            const data = await res?.json().catch(() => null);
            setError(data?.error ?? "Não foi possível responder ao convite. Tente de novo.");
            setBusy(null);
            return;
        }
        router.push("/inicio");
        router.refresh();
    }

    return (
        <div className="flex flex-col gap-2">
            <div className={compact ? "flex gap-2" : "flex flex-col gap-2"}>
                <Button onClick={() => answer("accept")} loading={busy === "accept"} disabled={busy !== null} className={compact ? "" : "w-full"}>
                    Aceitar convite
                </Button>
                <Button variant="ghost" onClick={() => answer("decline")} loading={busy === "decline"} disabled={busy !== null} className={compact ? "" : "w-full"}>
                    Recusar
                </Button>
            </div>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </div>
    );
}
