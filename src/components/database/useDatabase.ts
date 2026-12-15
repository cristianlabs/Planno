"use client";

import { useEffect, useRef, useState } from "react";
import type { DatabaseData, DbProperty, DbRow, DbView, Person, PropertyConfig, PropertyType, SelectOption } from "@/types/database";
import { SELECT_COLORS } from "@/types/database";
import { applyOptionChange } from "@/lib/options";
import type { OptionChange } from "@/lib/validations/database";

function withValue(row: DbRow, propertyId: string, value: unknown): DbRow {
    return { ...row, values: [...row.values.filter((v) => v.propertyId !== propertyId), { propertyId, value }] };
}

export type DatabaseController = ReturnType<typeof useDatabase>;

/** Estado único da tabela, compartilhado por todas as visões. */
export function useDatabase(initial: DatabaseData, people: Person[]) {
    const [properties, setProperties] = useState<DbProperty[]>(initial.properties);
    const [rows, setRows] = useState<DbRow[]>(initial.rows);
    const [views, setViews] = useState<DbView[]>(initial.views);
    const [failed, setFailed] = useState(false);
    const saving = useRef(0);
    const edits = useRef(0);

    // Ao voltar para a aba, busca o quadro de novo, com o que outras pessoas mudaram enquanto isso.
    // Não fica consultando o servidor: só quando a pessoa volta, e no máximo a cada 10 segundos.
    useEffect(() => {
        let last = Date.now();
        async function reload() {
            if (document.visibilityState !== "visible" || saving.current > 0 || Date.now() - last < 10_000) return;
            last = Date.now();
            const before = edits.current;
            const res = await fetch(`/api/databases/${initial.id}`).catch(() => null);
            // Uma edição começou enquanto buscava: a resposta já pode estar velha.
            if (!res?.ok || edits.current !== before) return;
            const fresh: DatabaseData = await res.json();
            setProperties(fresh.properties);
            setRows(fresh.rows);
            setViews(fresh.views);
        }
        window.addEventListener("focus", reload);
        document.addEventListener("visibilitychange", reload);
        return () => {
            window.removeEventListener("focus", reload);
            document.removeEventListener("visibilitychange", reload);
        };
    }, [initial.id]);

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
        return res.json();
    }

    function updateProperty(id: string, data: Partial<DbProperty>) {
        setProperties((prev) => prev.map((p) => (p.id === id ? { ...p, ...data } : p)));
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
        id: initial.id,
        people,
        properties,
        rows,
        views,
        failed,

        setCellValue(rowId: string, propertyId: string, value: unknown) {
            setRows((prev) => prev.map((r) => (r.id === rowId ? withValue(r, propertyId, value) : r)));
            return send("PUT", "/values", { rowId, propertyId, value });
        },

        async addRow(values: { propertyId: string; value: string }[] = []) {
            const row = await send<DbRow>("POST", "/rows", { values });
            if (row) setRows((prev) => [...prev, row]);
            return row;
        },

        /** Tira o card do resumo semanal por e-mail, ou põe de volta. Se falhar, volta ao que estava. */
        async setHiddenFromDigest(rowId: string, hiddenFromDigest: boolean) {
            setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, hiddenFromDigest } : r)));
            const saved = await send("PATCH", `/rows/${rowId}`, { hiddenFromDigest });
            if (!saved) setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, hiddenFromDigest: !hiddenFromDigest } : r)));
        },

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

        async addProperty(name = "Propriedade", type: PropertyType = "TEXT") {
            const property = await send<DbProperty>("POST", "/properties", { name, type });
            if (property) setProperties((prev) => [...prev, property]);
        },

        renameProperty: (id: string, name: string) => updateProperty(id, { name }),
        changePropertyType: (id: string, type: PropertyType) => updateProperty(id, { type }),
        updatePropertyConfig: (id: string, config: PropertyConfig) => updateProperty(id, { config }),

        removeProperty(id: string) {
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
    };
}
