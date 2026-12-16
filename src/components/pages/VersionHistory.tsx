"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { clsx } from "clsx";
import { History, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { activityWhen } from "@/lib/card-history-text";
import { PublicContent } from "./PublicContent";

interface Version {
    id: string;
    savedAt: string;
    restoredFrom: string | null;
    author: { name: string } | null;
}

const shortDate = (iso: string) =>
    new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Versões anteriores do texto da página: escolher uma mostra como estava, e dá para voltar a ela. */
export function VersionHistory({ pageId, onClose }: { pageId: string; onClose: () => void }) {
    const router = useRouter();
    const [versions, setVersions] = useState<Version[] | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [preview, setPreview] = useState<{ id: string; content: object | null } | null>(null);
    const [failed, setFailed] = useState(false);
    const [restoring, setRestoring] = useState(false);

    useEffect(() => {
        let active = true;
        fetch(`/api/pages/${pageId}/versions`)
            .then((res) => (res.ok ? res.json() : Promise.reject()))
            .then((list: Version[]) => {
                if (!active) return;
                setVersions(list);
                setSelectedId(list[0]?.id ?? null);
            })
            .catch(() => { if (active) setFailed(true); });
        return () => { active = false; };
    }, [pageId]);

    useEffect(() => {
        if (!selectedId) return;
        let active = true;
        fetch(`/api/pages/${pageId}/versions/${selectedId}`)
            .then((res) => (res.ok ? res.json() : Promise.reject()))
            .then(({ content }) => { if (active) setPreview({ id: selectedId, content }); })
            .catch(() => { if (active) setPreview({ id: selectedId, content: null }); });
        return () => { active = false; };
    }, [pageId, selectedId]);

    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape") onClose();
        }
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [onClose]);

    async function restore() {
        if (!selectedId) return;
        setRestoring(true);
        const res = await fetch(`/api/pages/${pageId}/versions/${selectedId}`, { method: "POST" }).catch(() => null);
        if (!res?.ok) {
            setRestoring(false);
            return alert("Não foi possível restaurar esta versão.");
        }
        // A página é montada de novo, com o texto restaurado no editor.
        onClose();
        router.refresh();
    }

    const shown = preview?.id === selectedId ? preview : null;
    const isCurrent = selectedId === versions?.[0]?.id;

    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm sm:p-6"
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Histórico de versões"
                className="flex h-full w-full max-w-5xl flex-col overflow-hidden bg-white dark:bg-neutral-900 sm:h-[85vh] sm:rounded-2xl sm:border sm:border-neutral-200 sm:shadow-2xl sm:dark:border-neutral-700"
            >
                <div className="flex items-center gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
                    <History className="h-4 w-4 shrink-0 text-blue-600" />
                    <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-neutral-800 dark:text-neutral-100">Histórico de versões</h2>
                    {selectedId && !isCurrent && (
                        <Button size="sm" onClick={restore} loading={restoring} disabled={!shown?.content}>
                            <RotateCcw className="h-3.5 w-3.5" />
                            Restaurar esta versão
                        </Button>
                    )}
                    <button autoFocus onClick={onClose} aria-label="Fechar" className="rounded-lg p-2 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {failed && <p role="alert" className="p-4 text-sm text-red-500">Não foi possível carregar as versões.</p>}
                {!failed && !versions && <p className="p-4 text-sm text-neutral-400">Carregando…</p>}
                {versions?.length === 0 && (
                    <p className="p-4 text-sm text-neutral-500">Nenhuma versão ainda. Elas começam a ser guardadas na próxima vez que o texto for alterado.</p>
                )}

                {versions && versions.length > 0 && (
                    <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
                        <ol className="max-h-[35%] shrink-0 overflow-y-auto border-b border-neutral-200 p-2 dark:border-neutral-800 sm:max-h-none sm:w-64 sm:border-b-0 sm:border-r">
                            {versions.map((v, i) => (
                                <li key={v.id}>
                                    <button
                                        onClick={() => setSelectedId(v.id)}
                                        aria-current={v.id === selectedId}
                                        title={new Date(v.savedAt).toLocaleString("pt-BR")}
                                        className={clsx(
                                            "w-full rounded-lg px-3 py-2 text-left",
                                            v.id === selectedId ? "bg-blue-50 dark:bg-blue-950/40" : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
                                        )}
                                    >
                                        <span className="block text-sm font-medium text-neutral-800 dark:text-neutral-100">
                                            {activityWhen(v.savedAt)}
                                            {i === 0 && <span className="ml-1.5 text-xs font-normal text-blue-600">atual</span>}
                                        </span>
                                        <span className="block truncate text-xs text-neutral-500">{v.author?.name ?? "Autor não registrado"}</span>
                                        {v.restoredFrom && <span className="block text-xs text-neutral-400">Restaurada de {shortDate(v.restoredFrom)}</span>}
                                    </button>
                                </li>
                            ))}
                        </ol>
                        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8">
                            {!shown && <p className="text-sm text-neutral-400">Carregando…</p>}
                            {shown?.content && <PublicContent key={shown.id} content={shown.content} />}
                            {shown && !shown.content && <p role="alert" className="text-sm text-red-500">Não foi possível carregar esta versão.</p>}
                        </div>
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}
