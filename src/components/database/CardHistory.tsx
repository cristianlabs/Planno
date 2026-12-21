"use client";

import { useEffect, useState } from "react";
import { ChevronDown, History } from "lucide-react";
import clsx from "clsx";
import { activityText, activityWhen, type CardActivityItem } from "@/lib/card-history-text";

interface CardHistoryProps {
    dbId: string;
    rowId: string;
    /** Muda a cada mudança salva, para buscar o histórico de novo. */
    version: number;
}

/** Quem mudou o quê no card. Fica fechado até a pessoa abrir; aberto, acompanha as mudanças. */
export function CardHistory({ dbId, rowId, version }: CardHistoryProps) {
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState<CardActivityItem[] | null>(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        if (!open) return;
        let active = true;
        fetch(`/api/databases/${dbId}/rows/${rowId}/history`)
            .then((res) => (res.ok ? res.json() : Promise.reject()))
            .then((data: CardActivityItem[]) => {
                if (!active) return;
                setItems(data);
                setError(false);
            })
            .catch(() => { if (active) setError(true); });
        return () => { active = false; };
    }, [open, dbId, rowId, version]);

    return (
        <section aria-label="Histórico do card" className="mt-6">
            <button
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                className="flex w-full items-center gap-2 rounded-lg py-1 text-left text-sm font-semibold text-neutral-800 dark:text-neutral-200"
            >
                <History className="h-4 w-4 text-blue-600" />
                Histórico
                <ChevronDown className={clsx("ml-auto h-4 w-4 text-neutral-400 transition-transform", open && "rotate-180")} />
            </button>

            {open && (
                <div className="mt-2">
                    {error && <p className="text-xs text-red-500">Não foi possível carregar o histórico.</p>}
                    {!error && items === null && <p className="text-xs text-neutral-400">Carregando…</p>}
                    {items?.length === 0 && (
                        <p className="text-xs text-neutral-400">Nenhuma mudança registrada. Cards criados antes do histórico começam a contar a partir de agora.</p>
                    )}
                    {items && items.length > 0 && (
                        <ol className="flex flex-col border-l border-neutral-200 dark:border-neutral-700">
                            {items.map((item) => (
                                <li key={item.id} className="relative py-1.5 pl-4 text-sm">
                                    <span className="absolute -left-[4.5px] top-3 h-2 w-2 rounded-full bg-neutral-300 dark:bg-neutral-600" />
                                    <p className="break-words text-neutral-600 dark:text-neutral-300">
                                        {typeof item.data.automation === "string" ? (
                                            <span title={item.data.automation} className="font-medium text-violet-700 dark:text-violet-300">Automação</span>
                                        ) : (
                                            <span className="font-medium text-neutral-800 dark:text-neutral-100">{item.actor?.name ?? "Conta excluída"}</span>
                                        )}{" "}
                                        {activityText(item)}
                                    </p>
                                    <time dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString("pt-BR")} className="text-xs text-neutral-400">
                                        {activityWhen(item.createdAt)}
                                    </time>
                                </li>
                            ))}
                        </ol>
                    )}
                </div>
            )}
        </section>
    );
}
