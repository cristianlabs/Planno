"use client";

import { clsx } from "clsx";
import { SavedFilters, SaveFilter } from "./SavedFilters";
import type { DatabaseController } from "./useDatabase";
import { NONE, type useFilters } from "./useFilters";

interface FilterBarProps {
    db: DatabaseController;
    filter: ReturnType<typeof useFilters>;
    canEdit: boolean;
}

export function FilterBar({ db, filter, canEdit }: FilterBarProps) {
    const has = (type: string) => db.properties.some((p) => p.type === type);
    const tags = db.properties.filter((p) => p.type === "MULTI_SELECT").flatMap((p) => p.config?.options ?? []);
    const { person, tag, due } = filter.filters;
    // Um filtro ligado continua à vista mesmo se o campo dele sair do quadro, para dar para desligar.
    const show = { person: has("PERSON") || person, tag: tags.length > 0 || tag, due: has("DATE") || due };
    if (!show.person && !show.tag && !show.due && db.savedFilters.length === 0) return null;

    return (
        <>
            <SavedFilters db={db} filter={filter} canEdit={canEdit} />
            <div role="group" aria-label="Filtros" className="flex flex-wrap items-center gap-2 pt-3">
                {show.person && (
                    <FilterSelect label="Responsável" value={person} onChange={(person) => filter.set({ person })}>
                        {db.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        <option value={NONE}>Sem responsável</option>
                        {person && person !== NONE && !db.people.some((p) => p.id === person) && <option value={person}>Pessoa fora do workspace</option>}
                    </FilterSelect>
                )}
                {show.tag && (
                    <FilterSelect label="Etiqueta" value={tag} onChange={(tag) => filter.set({ tag })}>
                        {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        {tag && !tags.some((t) => t.id === tag) && <option value={tag}>Etiqueta excluída</option>}
                    </FilterSelect>
                )}
                {show.due && (
                    <FilterSelect label="Prazo" value={due} onChange={(due) => filter.set({ due })}>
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
                {canEdit && filter.active && <SaveFilter db={db} filters={filter.filters} />}
            </div>
        </>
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
