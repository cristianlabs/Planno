"use client";

import Link from "next/link";
import { useWorkspaceStore } from "@/stores/workspace";

/** Faixa no alto de todas as telas enquanto o workspace em uso está marcado para ser apagado. */
export function DeletionNotice() {
    const workspace = useWorkspaceStore((s) => s.currentWorkspace());
    if (!workspace?.deleteAt) return null;
    return (
        <p role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            O workspace <strong>{workspace.name}</strong> será apagado em {new Date(workspace.deleteAt).toLocaleDateString("pt-BR")}.{" "}
            {workspace.role === "OWNER"
                ? <Link href="/configuracoes?aba=workspace" className="font-medium underline">Desistir</Link>
                : "Guarde antes o que você precisar."}
        </p>
    );
}
