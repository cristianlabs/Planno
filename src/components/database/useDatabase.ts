"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChecklistItem, DatabaseData, DbProperty, DbRow, DbView, FilterCriteria, Person, PropertyConfig, PropertyType, SavedFilter, SelectOption } from "@/types/database";
import { SELECT_COLORS } from "@/types/database";
import { ask, useLiveCheck } from "@/components/useLiveCheck";
import { applyOptionChange } from "@/lib/options";
import { type BoardChanges, withChanges } from "@/lib/board-changes";
import type { ImportTarget } from "@/lib/import-cards";
import type { CardRepeat } from "@/lib/card-repeat";
import type { RepeatResult } from "@/lib/repeat-card";
import type { OptionChange } from "@/lib/validations/database";

const CHECK_EVERY = 3_000;

function withValue(row: DbRow, propertyId: string, value: unknown): DbRow {
    return { ...row, values: [...row.values.filter((v) => v.propertyId !== propertyId), { propertyId, value }] };
}

export type DatabaseController = ReturnType<typeof useDatabase>;

/** Estado único da tabela, compartilhado por todas as visões. */
export function useDatabase(initial: DatabaseData, people: Person[]) {
    const [properties, setProperties] = useState<DbProperty[]>(initial.properties);
    const [rows, setRows] = useState<DbRow[]>(initial.rows);
    const [views, setViews] = useState<DbView[]>(initial.views);
    const [savedFilters, setSavedFilters] = useState<SavedFilter[]>(initial.savedFilters);
    /** Uma alteração não foi salva: true, ou o motivo que o servidor deu. */
    const [failed, setFailed] = useState<boolean | string>(false);
    /** Cards criados nesta tela, que continuam à vista mesmo sem combinar com o filtro. */
    const [created, setCreated] = useState<ReadonlySet<string>>(new Set());
    /** O que a repetição acabou de fazer, para avisar quem concluiu o card. */
    const [repeated, setRepeated] = useState<RepeatResult>(null);
    const clearRepeated = useCallback(() => setRepeated(null), []);
    const version = useRef(initial.version);
    const held = useRef(0);
    const saving = useRef(0);
    const edits = useRef(0);
    const savedListeners = useRef(new Set<(fromServer: boolean) => void>());
    /** Falso enquanto a tela só tem os primeiros cards de um quadro grande (veja boardForPage). */
    const [complete, setComplete] = useState(!initial.partial);
    const isComplete = useRef(complete);
    /** Os cards na tela, para aplicar as mudanças que chegam. */
    const latestRows = useRef(rows);
    useEffect(() => { latestRows.current = rows; }, [rows]);

    /**
     * Avisa `listener` toda vez que uma mudança chega ao servidor ou, com `fromServer`, vem dele.
     * Devolve como parar de avisar.
     */
    const onSaved = useCallback((listener: (fromServer: boolean) => void) => {
        savedListeners.current.add(listener);
        return () => { savedListeners.current.delete(listener); };
    }, []);

    /** Segura as mudanças dos outros enquanto a pessoa arrasta algo. Devolve como voltar a recebê-las. */
    const hold = useCallback(() => {
        held.current++;
        return () => { held.current--; };
    }, []);

    /** Troca o que está na tela pelo que veio do servidor. */
    const applyFresh = useCallback((fresh: DatabaseData) => {
        version.current = fresh.version;
        setProperties(fresh.properties);
        setRows(fresh.rows);
        setViews(fresh.views);
        setSavedFilters(fresh.savedFilters);
        savedListeners.current.forEach((listener) => listener(true));
    }, []);

    // Quadro grande: a página veio só com os primeiros cards, e o resto vem agora. Se uma edição
    // atravessar a busca, a resposta pode estar velha: tenta de novo.
    useEffect(() => {
        if (isComplete.current) return;
        let stopped = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        async function load() {
            const before = edits.current;
            const fresh: DatabaseData | null = await fetch(`/api/databases/${initial.id}`)
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null);
            if (stopped) return;
            if (fresh && saving.current === 0 && held.current === 0 && edits.current === before) {
                applyFresh(fresh);
                isComplete.current = true;
                setComplete(true);
            } else {
                timer = setTimeout(() => void load(), fresh ? 500 : 3_000);
            }
        }
        void load();
        return () => {
            stopped = true;
            clearTimeout(timer);
        };
    }, [initial.id, applyFresh]);

    // Quadro ao vivo: pergunta se a versão mudou e só então recebe os cards.
    useLiveCheck(initial.id, CHECK_EVERY, async (isClosed) => {
        if (!isComplete.current || saving.current > 0 || held.current > 0) return true;
        const changed = await ask({ kind: "board", dbId: initial.id, since: String(version.current) });
        if (changed !== true) return changed === false;
        if (isClosed() || saving.current > 0 || held.current > 0) return true;
        const before = edits.current;
        const res = await fetch(`/api/databases/${initial.id}?since=${version.current}&changes=1`).catch(() => null);
        if (res?.status === 204) return true;
        const fresh: DatabaseData | BoardChanges | null = res?.ok ? await res.json().catch(() => null) : null;
        if (!fresh) return false;
        // Se uma edição ou um arraste começou enquanto buscava, a resposta já pode estar velha.
        if (isClosed() || edits.current !== before || held.current > 0) return true;
        if (!("changed" in fresh)) {
            applyFresh(fresh);
            return true;
        }
        const merged = withChanges(latestRows.current, fresh);
        // Um card apagado de vez não vem nas mudanças: se a conta não fecha, busca o quadro inteiro.
        if (merged.length !== fresh.total) {
            await reload();
            return true;
        }
        const { changed: _c, removed: _r, total: _t, ...rest } = fresh;
        applyFresh({ ...rest, id: initial.id, pageId: initial.pageId, rows: merged });
        return true;
    });

    async function send<T>(method: string, path: string, body?: unknown): Promise<T | null> {
        saving.current++;
        edits.current++;
        const res = await fetch(`/api/databases/${initial.id}${path}`, {
            method,
            headers: { "Content-Type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
        }).catch(() => null).finally(() => saving.current--);
        if (!res?.ok) {
            const reason = res && [413, 422].includes(res.status) ? (await res.json().catch(() => null))?.error : null;
            setFailed(typeof reason === "string" ? reason : true);
            return null;
        }
        const data = await res.json();
        savedListeners.current.forEach((listener) => listener(false));
        return data;
    }

    /** Busca o quadro já, sem esperar a próxima consulta. Se não der, ela traz as mudanças. */
    async function reload() {
        const before = edits.current;
        const fresh = await fetch(`/api/databases/${initial.id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        if (fresh && saving.current === 0 && held.current === 0 && edits.current === before) applyFresh(fresh);
    }

    /**
     * Concluir um card que se repete cria outro, e reabri-lo desfaz; uma automação pode ter mudado o
     * card. Mostra isso na hora, sem esperar a próxima consulta.
     */
    async function afterSave(saved: { repeat?: RepeatResult; automated?: boolean } | null) {
        const result = saved?.repeat;
        if (result) {
            // O card novo fica à vista mesmo com filtro ou numa coluna com "Ver mais".
            if ("created" in result) setCreated((prev) => new Set(prev).add(result.created));
            setRepeated(result);
        }
        if (result || saved?.automated) await reload();
    }

    /** Troca a checklist de um card na tela. */
    function setChecklist(rowId: string, change: (items: ChecklistItem[]) => ChecklistItem[]) {
        setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, checklist: change(r.checklist ?? []) } : r)));
    }

    function updateProperty(id: string, data: Partial<DbProperty>) {
        setProperties((prev) => prev.map((p) => (p.id === id ? { ...p, ...data } : p)));
    }

    /** Mudança que o menu do campo já salvou por conta própria. Conta como edição, para uma busca em curso não a desfazer. */
    function propertySaved(id: string, data: Partial<DbProperty>) {
        edits.current++;
        updateProperty(id, data);
    }

    /** Mostra a mudança na hora e depois fica com a lista do servidor, que inclui o que outros mudaram. */
    async function changeOption(propertyId: string, option: OptionChange) {
        setProperties((prev) => prev.map((p) => p.id !== propertyId ? p : {
            ...p, config: { ...p.config, options: applyOptionChange(p.config?.options ?? [], option) },
        }));
        const saved = await send<DbProperty>("PATCH", `/properties/${propertyId}`, { option });
        if (saved) updateProperty(propertyId, { config: saved.config });
        return saved;
    }

    return {
        onSaved,
        hold,
        created,
        id: initial.id,
        /** Todos os cards já chegaram. Antes disso, arrastar fica desligado: a posição sairia errada. */
        complete,
        people,
        properties,
        rows,
        views,
        savedFilters,
        failed,
        repeated,
        clearRepeated,

        async setCellValue(rowId: string, propertyId: string, value: unknown) {
            setRows((prev) => prev.map((r) => (r.id === rowId ? withValue(r, propertyId, value) : r)));
            const saved = await send<{ repeat?: RepeatResult; automated?: boolean }>("PUT", "/values", { rowId, propertyId, value });
            await afterSave(saved);
            return saved;
        },

        async addRow(values: { propertyId: string; value: string }[] = []) {
            const row = await send<DbRow>("POST", "/rows", { values });
            if (row) {
                setCreated((prev) => new Set(prev).add(row.id));
                setRows((prev) => [...prev, row]);
            }
            return row;
        },

        /** Importa uma planilha e mostra os cards novos. Devolve a mensagem de erro, ou null se deu certo. */
        async importSheet(columns: { name: string; target: ImportTarget }[], sheetRows: string[][]): Promise<string | null> {
            const res = await fetch(`/api/databases/${initial.id}/import`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ columns, rows: sheetRows }),
            }).catch(() => null);
            if (!res?.ok) {
                const data = await res?.json().catch(() => null);
                return data?.error ?? "Não foi possível importar. Confira a conexão e tente de novo.";
            }
            edits.current++;
            await reload();
            return null;
        },

        /** Tira o card do resumo semanal por e-mail, ou põe de volta. Se falhar, volta ao que estava. */
        async setHiddenFromDigest(rowId: string, hiddenFromDigest: boolean) {
            setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, hiddenFromDigest } : r)));
            const saved = await send("PATCH", `/rows/${rowId}`, { hiddenFromDigest });
            if (!saved) setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, hiddenFromDigest: !hiddenFromDigest } : r)));
        },

        /** Define a repetição do card; null: não repete. Se falhar, volta ao que estava. */
        async setRepeat(rowId: string, repeat: CardRepeat | null) {
            const old = rows.find((r) => r.id === rowId);
            setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, repeat, repeatDay: null } : r)));
            const saved = await send("PATCH", `/rows/${rowId}`, { repeat });
            if (!saved) setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, repeat: old?.repeat, repeatDay: old?.repeatDay } : r)));
        },

        /** Duplica o card; a cópia entra logo abaixo dele, como o servidor a posicionou. */
        async duplicateRow(rowId: string) {
            const copy = await send<DbRow>("POST", `/rows/${rowId}/duplicate`);
            if (copy) {
                setCreated((prev) => new Set(prev).add(copy.id));
                setRows((prev) => [...prev, copy].sort((a, b) => a.order - b.order));
            }
            return copy;
        },

        /** Manda o card para a lixeira. */
        deleteRow(rowId: string) {
            setRows((prev) => prev.filter((r) => r.id !== rowId));
            return send("DELETE", `/rows/${rowId}`);
        },

        /**
         * `rowIds` é a ordem completa das linhas depois do movimento, só para a tela. O servidor recebe
         * apenas os vizinhos do card na coluna e grava a posição dele, sem regravar os outros.
         */
        async moveRow(rowId: string, propertyId: string, value: string | null, rowIds: string[], neighbors: { afterId?: string; beforeId?: string }) {
            const position = new Map(rowIds.map((id, i) => [id, i]));
            setRows((prev) =>
                prev
                    .map((r) => (r.id === rowId ? withValue(r, propertyId, value) : r))
                    .sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0))
            );
            const saved = await send<{ order?: number; repeat?: RepeatResult; automated?: boolean }>("PATCH", "/rows", { rowId, propertyId, value, ...neighbors });
            if (saved?.order !== undefined) setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, order: saved.order! } : r)));
            await afterSave(saved);
        },

        /**
         * Checklist do card. Tudo aparece na hora e volta ao que era se o servidor recusar. O item
         * novo tem um id provisório ("tmp-…") até o servidor responder.
         */
        async addChecklistItem(rowId: string, text: string) {
            const tempId = `tmp-${crypto.randomUUID()}`;
            setChecklist(rowId, (items) => [...items, { id: tempId, text, done: false, order: (items.at(-1)?.order ?? -1) + 1 }]);
            const saved = await send<ChecklistItem>("POST", `/rows/${rowId}/checklist`, { text });
            setChecklist(rowId, (items) => (saved ? items.map((i) => (i.id === tempId ? saved : i)) : items.filter((i) => i.id !== tempId)));
        },

        async updateChecklistItem(rowId: string, item: ChecklistItem, data: Partial<Pick<ChecklistItem, "text" | "done">>) {
            setChecklist(rowId, (items) => items.map((i) => (i.id === item.id ? { ...i, ...data } : i)));
            const saved = await send<ChecklistItem & { automated?: boolean }>("PATCH", `/rows/${rowId}/checklist/${item.id}`, data);
            if (!saved) setChecklist(rowId, (items) => items.map((i) => (i.id === item.id ? item : i)));
            await afterSave(saved);
        },

        async deleteChecklistItem(rowId: string, item: ChecklistItem) {
            setChecklist(rowId, (items) => items.filter((i) => i.id !== item.id));
            const saved = await send<{ automated?: boolean }>("DELETE", `/rows/${rowId}/checklist/${item.id}`);
            if (!saved) setChecklist(rowId, (items) => [...items, item].sort((a, b) => a.order - b.order));
            await afterSave(saved);
        },

        /** `items` é a lista já na nova ordem. Só o item movido é gravado, entre os vizinhos. */
        async moveChecklistItem(rowId: string, items: ChecklistItem[], itemId: string) {
            const index = items.findIndex((i) => i.id === itemId);
            const before = items[index - 1]?.order;
            const after = items[index + 1]?.order;
            const order = before === undefined ? (after ?? 0) - 1 : after === undefined ? before + 1 : (before + after) / 2;
            const old = rows.find((r) => r.id === rowId)?.checklist ?? [];
            setChecklist(rowId, () => items.map((i) => (i.id === itemId ? { ...i, order } : i)));
            const saved = await send<ChecklistItem>("PATCH", `/rows/${rowId}/checklist/${itemId}`, { order });
            if (!saved) setChecklist(rowId, () => old);
        },

        async addProperty(name = "Propriedade", type: PropertyType = "TEXT") {
            const property = await send<DbProperty>("POST", "/properties", { name, type });
            if (property) setProperties((prev) => [...prev, property]);
        },

        renameProperty: (id: string, name: string) => propertySaved(id, { name }),
        changePropertyType: (id: string, type: PropertyType) => propertySaved(id, { type }),
        updatePropertyConfig: (id: string, config: PropertyConfig) => propertySaved(id, { config }),

        removeProperty(id: string) {
            edits.current++;
            setProperties((prev) => prev.filter((p) => p.id !== id));
            setRows((prev) => prev.map((r) => ({ ...r, values: r.values.filter((v) => v.propertyId !== id) })));
        },

        changeOption,

        addOption(property: DbProperty, name: string) {
            const options = property.config?.options ?? [];
            const option: SelectOption = {
                id: crypto.randomUUID(),
                name,
                color: SELECT_COLORS[options.length % SELECT_COLORS.length],
            };
            return changeOption(property.id, { action: "add", option });
        },

        /** Adiciona a visão de quadro ou de calendário, com o campo que ela usa se faltar. */
        async addView(type: "KANBAN" | "CALENDAR") {
            const result = await send<{ view: DbView; property: DbProperty | null }>("POST", "/views", { type });
            if (!result) return null;
            const { view, property } = result;
            if (property) setProperties((prev) => [...prev, property]);
            setViews((prev) => [...prev, view]);
            return view;
        },

        async saveFilter(name: string, criteria: FilterCriteria) {
            const saved = await send<SavedFilter>("POST", "/filters", { name, criteria });
            if (saved) setSavedFilters((prev) => [...prev, saved]);
        },

        async updateFilter(id: string, data: { name?: string; criteria?: FilterCriteria }) {
            const saved = await send<SavedFilter>("PATCH", `/filters/${id}`, data);
            if (saved) setSavedFilters((prev) => prev.map((f) => (f.id === id ? saved : f)));
        },

        async deleteFilter(id: string) {
            const ok = await send("DELETE", `/filters/${id}`);
            if (ok) setSavedFilters((prev) => prev.filter((f) => f.id !== id));
        },
    };
}
