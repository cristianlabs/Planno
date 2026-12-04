"use client";

import { clsx } from "clsx";
import type { DatabaseController } from "./useDatabase";
import { NONE, type useFilters } from "./useFilters";

interface FilterBarProps {
    db: DatabaseController;
    filter: ReturnType<typeof useFilters>;
}

export function FilterBar({ db, filter }: FilterBarProps) {
    const has = (type: string) => db.properties.some((p) => p.type === type);
    const tags = db.properties.filter((p) => p.type === "MULTI_SELECT").flatMap((p) => p.config?.options ?? []);
    if (!has("PERSON") && !has("DATE") && tags.length === 0) return null;

    return (
        <div role="group" aria-label="Filtros" className="flex flex-wrap items-center gap-2 pt-3">
            {has("PERSON") && (
                <FilterSelect label="Responsável" value={filter.filters.person} onChange={(person) => filter.set({ person })}>
                    {db.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    <option value={NONE}>Sem responsável</option>
                </FilterSelect>
            )}
            {tags.length > 0 && (
                <FilterSelect label="Etiqueta" value={filter.filters.tag} onChange={(tag) => filter.set({ tag })}>
                    {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </FilterSelect>
            )}
            {has("DATE") && (
                <FilterSelect label="Prazo" value={filter.filters.due} onChange={(due) => filter.set({ due })}>
                    <option value="late">Atrasados</option>
                    <option value="today">Hoje</option>
                    <option value="week">Próximos 7 dias</option>
                    <option value={NONE}>Sem prazo</option>
                </FilterSelect>
            )}
            {filter.active && (
                <>
                    <span role="status" className="text-xs text-neutral-500">{filter.rows.length} de {db.rows.length}</span>
                    <button onClick={filter.clear} className="text-xs text-blue-600 hover:underline">Limpar filtros</button>
                </>
            )}
        </div>
    );
}

function FilterSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: React.ReactNode }) {
    return (
        <select
            aria-label={label}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={clsx(
                "max-w-44 rounded-lg border bg-white px-2 py-1 text-xs outline-none focus:border-blue-500 dark:bg-neutral-900",
                value ? "border-blue-500 text-blue-600 dark:text-blue-400" : "border-neutral-200 text-neutral-500 dark:border-neutral-700"
            )}
        >
            <option value="">{label}: todos</option>
            {children}
        </select>
    );
}
