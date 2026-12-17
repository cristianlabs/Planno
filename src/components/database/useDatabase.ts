"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChecklistItem, DatabaseData, DbProperty, DbRow, DbView, FilterCriteria, Person, PropertyConfig, PropertyType, SavedFilter, SelectOption } from "@/types/database";
import { SELECT_COLORS } from "@/types/database";
import { applyOptionChange } from "@/lib/options";
import type { ImportTarget } from "@/lib/import-cards";
import type { OptionChange } from "@/lib/validations/database";

const CHECK_EVERY = 3_000;
const RETRY_AFTER = 30_000;
const IDLE_AFTER = 5 * 60_000;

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
    const [failed, setFailed] = useState(false);
    /** Cards criados nesta tela, que continuam à vista mesmo sem combinar com o filtro. */
    const [created, setCreated] = useState<ReadonlySet<string>>(new Set());
    const version = useRef(initial.version);
    const held = useRef(0);
    const saving = useRef(0);
    const edits = useRef(0);
    const savedListeners = useRef(new Set<(fromServer: boolean) => void>());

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

    // Quadro ao vivo: pergunta a cada 3 segundos se a versão mudou e só então recebe os cards. Aba
    // escondida ou parada há 5 minutos não pergunta, para o banco (Neon) poder hibernar.
    useEffect(() => {
        let lastActivity = Date.now();
        let retryAt = 0;
        let checking = false;
        let closed = false;
        const idle = () => document.hidden || Date.now() - lastActivity > IDLE_AFTER;

        async function check() {
            if (checking || idle() || saving.current > 0 || held.current > 0 || Date.now() < retryAt) return;
            checking = true;
            const before = edits.current;
            const res = await fetch(`/api/databases/${initial.id}?since=${version.current}`).catch(() => null);
            const fresh: DatabaseData | null = res?.status === 200 ? await res.json().catch(() => null) : null;
            checking = false;
            // Sem conexão ou sem acesso: espera mais antes de tentar de novo.
            if (!fresh && res?.status !== 204) retryAt = Date.now() + RETRY_AFTER;
            // Uma edição ou um arraste começou enquanto buscava: a resposta já pode estar velha.
            if (!fresh || closed || edits.current !== before || held.current > 0) return;
            applyFresh(fresh);
        }
        function onActivity() {
            const wasIdle = idle();
            lastActivity = Date.now();
            if (wasIdle) void check();
        }
        function onReturn() {
            if (document.hidden) return;
            lastActivity = Date.now();
            retryAt = 0;
            void check();
        }

        void check();
        const timer = setInterval(() => void check(), CHECK_EVERY);
        const events = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
        events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
        window.addEventListener("focus", onReturn);
        window.addEventListener("online", onReturn);
        document.addEventListener("visibilitychange", onReturn);
        return () => {
            closed = true;
            clearInterval(timer);
            events.forEach((e) => window.removeEventListener(e, onActivity));
            window.removeEventListener("focus", onReturn);
            window.removeEventListener("online", onReturn);
            document.removeEventListener("visibilitychange", onReturn);
        };
    }, [initial.id, applyFresh]);

    async function send<T>(method: string, path: string, body?: unknown): Promise<T | null> {
        saving.current++;
        edits.current++;
        const res = await fetch(`/api/databases/${initial.id}${path}`, {
            method,
            headers: { "Content-Type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
        }).catch(() => null).finally(() => saving.current--);
        if (!res?.ok) {
            setFailed(true);
            return null;
        }
        const data = await res.json();
        savedListeners.current.forEach((listener) => listener(false));
        return data;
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
        people,
        properties,
        rows,
        views,
        savedFilters,
        failed,

        setCellValue(rowId: string, propertyId: string, value: unknown) {
            setRows((prev) => prev.map((r) => (r.id === rowId ? withValue(r, propertyId, value) : r)));
            return send("PUT", "/values", { rowId, propertyId, value });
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
            // Se esta busca falhar, a próxima consulta do quadro ao vivo traz os cards.
            const fresh = await fetch(`/api/databases/${initial.id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
            if (fresh && saving.current === 0) applyFresh(fresh);
            return null;
        },

        /** Tira o card do resumo semanal por e-mail, ou põe de volta. Se falhar, volta ao que estava. */
        async setHiddenFromDigest(rowId: string, hiddenFromDigest: boolean) {
            setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, hiddenFromDigest } : r)));
            const saved = await send("PATCH", `/rows/${rowId}`, { hiddenFromDigest });
            if (!saved) setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, hiddenFromDigest: !hiddenFromDigest } : r)));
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
            const saved = await send<{ order?: number }>("PATCH", "/rows", { rowId, propertyId, value, ...neighbors });
            if (saved?.order !== undefined) setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, order: saved.order! } : r)));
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
            const saved = await send<ChecklistItem>("PATCH", `/rows/${rowId}/checklist/${item.id}`, data);
            if (!saved) setChecklist(rowId, (items) => items.map((i) => (i.id === item.id ? item : i)));
        },

        async deleteChecklistItem(rowId: string, item: ChecklistItem) {
            setChecklist(rowId, (items) => items.filter((i) => i.id !== item.id));
            const ok = await send("DELETE", `/rows/${rowId}/checklist/${item.id}`);
            if (!ok) setChecklist(rowId, (items) => [...items, item].sort((a, b) => a.order - b.order));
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
