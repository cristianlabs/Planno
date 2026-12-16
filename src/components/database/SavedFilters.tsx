"use client";

import { useRef, useState, type FormEvent } from "react";
import { Bookmark, MoreHorizontal, RefreshCw, Trash2 } from "lucide-react";
import { clsx } from "clsx";
import type { FilterCriteria, SavedFilter } from "@/types/database";
import { Popover } from "@/components/ui/Popover";
import type { DatabaseController } from "./useDatabase";
import { sameFilters, type useFilters } from "./useFilters";

const INPUT_CLASS =
    "w-full rounded border border-neutral-200 bg-transparent px-2 py-1 text-xs outline-none focus:border-blue-500 dark:border-neutral-700";
const ITEM_CLASS =
    "flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-neutral-800";

const nameTaken = (filters: SavedFilter[], name: string, exceptId?: string) =>
    filters.some((f) => f.id !== exceptId && f.name.toLowerCase() === name.trim().toLowerCase());

const NameTaken = () => <p role="alert" className="pt-1 text-xs text-red-500">Já existe um filtro com esse nome.</p>;

interface SavedFiltersProps {
    db: DatabaseController;
    filter: ReturnType<typeof useFilters>;
    canEdit: boolean;
}

/** Os filtros salvos do quadro. Clicar liga o filtro; clicar no que está ligado desliga. */
export function SavedFilters({ db, filter, canEdit }: SavedFiltersProps) {
    if (db.savedFilters.length === 0) return null;
    return (
        <div role="group" aria-label="Filtros salvos" className="flex flex-wrap items-center gap-2 pt-3">
            {db.savedFilters.map((saved) => {
                const on = sameFilters(saved, filter.filters);
                return (
                    <span
                        key={saved.id}
                        className={clsx(
                            "flex items-center rounded-full border text-xs",
                            on
                                ? "border-blue-500 bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-400"
                                : "border-neutral-200 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
                        )}
                    >
                        <button
                            aria-pressed={on}
                            title={saved.name}
                            onClick={() => (on ? filter.clear() : filter.set({ person: saved.person, tag: saved.tag, due: saved.due }))}
                            className={clsx("max-w-48 truncate py-1 pl-3", canEdit ? "pr-1" : "pr-3")}
                        >
                            {saved.name}
                        </button>
                        {canEdit && <SavedFilterMenu db={db} saved={saved} current={filter.active && !on ? filter.filters : null} />}
                    </span>
                );
            })}
        </div>
    );
}

/** `current` são os filtros ligados na tela, se forem diferentes dos salvos aqui. */
function SavedFilterMenu({ db, saved, current }: { db: DatabaseController; saved: SavedFilter; current: FilterCriteria | null }) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    /** Nome ao abrir o menu: fechar sem mexer não desfaz o nome que outra pessoa deu nesse meio-tempo. */
    const [original, setOriginal] = useState("");
    const ref = useRef<HTMLSpanElement>(null);
    const taken = name !== original && nameTaken(db.savedFilters, name, saved.id);

    function toggle() {
        if (open) return close();
        setName(saved.name);
        setOriginal(saved.name);
        setOpen(true);
    }

    /** Fecha o menu e salva o nome, se mudou, e os filtros novos, se vierem. */
    function close(criteria?: FilterCriteria) {
        setOpen(false);
        const newName = name.trim();
        const renamed = newName && newName !== original && !taken ? newName : undefined;
        if (renamed || criteria) void db.updateFilter(saved.id, { name: renamed, criteria });
    }

    function remove() {
        if (!confirm(`Excluir o filtro "${saved.name}" para todos do quadro? Os cards não mudam.`)) return;
        setOpen(false);
        void db.deleteFilter(saved.id);
    }

    return (
        <span ref={ref} className="flex pr-1">
            <button
                onClick={toggle}
                aria-label={`Opções do filtro ${saved.name}`}
                aria-expanded={open}
                className="rounded-full p-1 text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800"
            >
                <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
            {open && (
                <Popover anchorRef={ref} onClose={() => close()} className="w-56 py-1">
                    <div className="px-3 py-2">
                        <input
                            autoFocus
                            onFocus={(e) => e.target.select()}
                            value={name}
                            maxLength={60}
                            onChange={(e) => setName(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter" && !taken) close(); }}
                            aria-label="Nome do filtro"
                            className={INPUT_CLASS}
                        />
                        {taken && <NameTaken />}
                    </div>
                    <button onClick={() => current && close(current)} disabled={!current} className={ITEM_CLASS}>
                        <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                        Trocar pelos filtros da tela
                    </button>
                    <button onClick={remove} className={`${ITEM_CLASS} text-red-500`}>
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        Excluir filtro
                    </button>
                </Popover>
            )}
        </span>
    );
}

/** Botão que salva os filtros ligados com um nome. Some quando eles já estão salvos. */
export function SaveFilter({ db, filters }: { db: DatabaseController; filters: FilterCriteria }) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const ref = useRef<HTMLSpanElement>(null);
    const taken = nameTaken(db.savedFilters, name);
    if (db.savedFilters.some((f) => sameFilters(f, filters))) return null;

    function save(e: FormEvent) {
        e.preventDefault();
        if (!name.trim() || taken) return;
        setOpen(false);
        setName("");
        void db.saveFilter(name.trim(), filters);
    }

    return (
        <span ref={ref}>
            <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-1 text-xs text-blue-600 hover:underline">
                <Bookmark className="h-3.5 w-3.5" />
                Salvar filtro
            </button>
            {open && (
                <Popover anchorRef={ref} onClose={() => setOpen(false)} className="w-60 p-3">
                    <form onSubmit={save}>
                        <input
                            autoFocus
                            value={name}
                            maxLength={60}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Ex.: Atrasados da semana"
                            aria-label="Nome do filtro"
                            className={INPUT_CLASS}
                        />
                        {taken && <NameTaken />}
                        <p className="py-2 text-xs text-neutral-500">Todos que abrem este quadro vão ver.</p>
                        <button
                            disabled={!name.trim() || taken}
                            className="w-full rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                        >
                            Salvar
                        </button>
                    </form>
                </Popover>
            )}
        </span>
    );
}
