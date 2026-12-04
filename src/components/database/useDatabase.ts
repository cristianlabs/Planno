"use client";

import { useState } from "react";
import type { DatabaseData, DbProperty, DbRow, DbView, Person, PropertyConfig, PropertyType, SelectOption } from "@/types/database";
import { SELECT_COLORS } from "@/types/database";

export function cellValue(row: DbRow, propertyId: string): unknown {
    return row.values.find((v) => v.propertyId === propertyId)?.value ?? null;
}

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

    async function send<T>(method: string, path: string, body?: unknown): Promise<T | null> {
        const res = await fetch(`/api/databases/${initial.id}${path}`, {
            method,
            headers: { "Content-Type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
        }).catch(() => null);
        if (!res?.ok) {
            setFailed(true);
            return null;
        }
        return res.json();
    }

    function updateProperty(id: string, data: Partial<DbProperty>) {
        setProperties((prev) => prev.map((p) => (p.id === id ? { ...p, ...data } : p)));
    }

    function setOptions(property: DbProperty, options: SelectOption[]) {
        const config = { ...property.config, options };
        updateProperty(property.id, { config });
        return send("PATCH", `/properties/${property.id}`, { config });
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
        },

        deleteRow(rowId: string) {
            setRows((prev) => prev.filter((r) => r.id !== rowId));
            return send("DELETE", `/rows/${rowId}`);
        },

        /** `rowIds` é a ordem completa das linhas depois do movimento. */
        moveRow(rowId: string, propertyId: string, value: string | null, rowIds: string[]) {
            setRows((prev) =>
                prev
                    .map((r) => (r.id === rowId ? withValue(r, propertyId, value) : r))
                    .sort((a, b) => rowIds.indexOf(a.id) - rowIds.indexOf(b.id))
            );
            return send("PATCH", "/rows", { rowId, propertyId, value, rowIds });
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

        setOptions,

        addOption(property: DbProperty, name: string) {
            const options = property.config?.options ?? [];
            const option: SelectOption = {
                id: crypto.randomUUID(),
                name,
                color: SELECT_COLORS[options.length % SELECT_COLORS.length],
            };
            return setOptions(property, [...options, option]);
        },

        async addBoard() {
            const result = await send<{ view: DbView; property: DbProperty | null }>("POST", "/views");
            if (!result) return null;
            const { view, property } = result;
            if (property) setProperties((prev) => [...prev, property]);
            setViews((prev) => [...prev, view]);
            return view;
        },
    };
}
