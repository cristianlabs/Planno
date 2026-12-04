"use client";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, MoreHorizontal, Trash2 } from "lucide-react";
import type { SelectOption } from "@/types/database";
import { isDoneColumn } from "@/lib/cards";
import { Popover } from "@/components/ui/Popover";

interface ColumnMenuProps {
    column: SelectOption;
    columns: SelectOption[];
    cardCount: number;
    onChange: (columns: SelectOption[]) => void;
}

const ITEM_CLASS =
    "flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-neutral-800";

export function ColumnMenu({ column, columns, cardCount, onChange }: ColumnMenuProps) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState(column.name);
    const ref = useRef<HTMLSpanElement>(null);
    const index = columns.findIndex((c) => c.id === column.id);

    function toggle() {
        if (open) return close();
        setName(column.name);
        setOpen(true);
    }

    /** Fecha o menu, salva o nome e a marcação, se mudaram, e move a coluna `step` posições. */
    function close(step = 0, done = isDoneColumn(column)) {
        setOpen(false);
        const newName = name.trim() || column.name;
        if (newName === column.name && step === 0 && done === isDoneColumn(column)) return;
        const next = columns.filter((c) => c.id !== column.id);
        next.splice(index + step, 0, { ...column, name: newName, done });
        onChange(next);
    }

    function remove() {
        const cards = cardCount === 1 ? "O card dela vai" : `Os ${cardCount} cards dela vão`;
        if (cardCount > 0 && !confirm(`Excluir a coluna "${column.name}"? ${cards} para "Sem status".`)) return;
        setOpen(false);
        onChange(columns.filter((c) => c.id !== column.id));
    }

    return (
        <span ref={ref} className="ml-auto">
            <button
                onClick={toggle}
                aria-label={`Opções da coluna ${column.name}`}
                className="rounded p-1 text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800"
            >
                <MoreHorizontal className="h-3.5 w-3.5" />
            </button>

            {open && (
                <Popover anchorRef={ref} onClose={() => close()} className="w-52 py-1">
                    <div className="px-3 py-2">
                        <input
                            autoFocus
                            onFocus={(e) => e.target.select()}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") close(); }}
                            aria-label="Nome da coluna"
                            className="w-full rounded border border-neutral-200 bg-transparent px-2 py-1 text-xs outline-none focus:border-blue-500 dark:border-neutral-700"
                        />
                    </div>
                    <button onClick={() => close(-1)} disabled={index === 0} className={ITEM_CLASS}>
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Mover para a esquerda
                    </button>
                    <button onClick={() => close(1)} disabled={index === columns.length - 1} className={ITEM_CLASS}>
                        <ArrowRight className="h-3.5 w-3.5" />
                        Mover para a direita
                    </button>
                    <button onClick={() => close(0, !isDoneColumn(column))} aria-pressed={isDoneColumn(column)} className={ITEM_CLASS}>
                        <CheckCircle2 className={`h-3.5 w-3.5 ${isDoneColumn(column) ? "text-green-600" : ""}`} />
                        {isDoneColumn(column) ? "Deixar de ser concluída" : "Marcar como concluída"}
                    </button>
                    <button onClick={remove} className={`${ITEM_CLASS} text-red-500`}>
                        <Trash2 className="h-3.5 w-3.5" />
                        Excluir coluna
                    </button>
                </Popover>
            )}
        </span>
    );
}
