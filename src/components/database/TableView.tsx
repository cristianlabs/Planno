"use client";

import { useState, useCallback } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { DatabaseData, DbProperty, DbRow, PropertyType, PropertyConfig } from "@/types/database";
import { CellRenderer } from "./CellRenderer";
import { PropertyHeader } from "./PropertyMenu";
import { clsx } from "clsx";

interface TableViewProps {
    db: DatabaseData;
    canEdit: boolean;
}

export function TableView({ db: initial, canEdit }: TableViewProps) {
    const [properties, setProperties] = useState<DbProperty[]>(initial.properties);
    const [rows, setRows] = useState<DbRow[]>(initial.rows);

    const getCellValue = (row: DbRow, propertyId: string) =>
        row.values.find((v) => v.propertyId === propertyId)?.value ?? null;

    const setCellValue = useCallback(
        async (rowId: string, propertyId: string, value: unknown) => {
            // optimistic update
            setRows((prev) =>
                prev.map((r) => {
                    if (r.id !== rowId) return r;
                    const existing = r.values.find((v) => v.propertyId === propertyId);
                    const values = existing
                        ? r.values.map((v) => (v.propertyId === propertyId ? { ...v, value } : v))
                        : [...r.values, { propertyId, value }];
                    return { ...r, values };
                })
            );

            await fetch(`/api/databases/${initial.id}/values`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rowId, propertyId, value }),
            });
        },
        [initial.id]
    );

    async function addRow() {
        const res = await fetch(`/api/databases/${initial.id}/rows`, { method: "POST" });
        if (res.ok) {
            const row = await res.json();
            setRows((prev) => [...prev, row]);
        }
    }

    async function deleteRow(rowId: string) {
        setRows((prev) => prev.filter((r) => r.id !== rowId));
        await fetch(`/api/databases/${initial.id}/rows/${rowId}`, { method: "DELETE" });
    }

    async function addProperty() {
        const res = await fetch(`/api/databases/${initial.id}/properties`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "Propriedade", type: "TEXT" }),
        });
        if (res.ok) {
            const prop = await res.json();
            setProperties((prev) => [...prev, prop]);
        }
    }

    function onRename(id: string, name: string) {
        setProperties((prev) => prev.map((p) => (p.id === id ? { ...p, name } : p)));
    }

    function onChangeType(id: string, type: PropertyType) {
        setProperties((prev) => prev.map((p) => (p.id === id ? { ...p, type } : p)));
    }

    function onDeleteProperty(id: string) {
        setProperties((prev) => prev.filter((p) => p.id !== id));
        setRows((prev) =>
            prev.map((r) => ({ ...r, values: r.values.filter((v) => v.propertyId !== id) }))
        );
    }

    function onUpdatePropertyConfig(propertyId: string, config: PropertyConfig) {
        setProperties((prev) => prev.map((p) => (p.id === propertyId ? { ...p, config } : p)));
    }

    const titleProp = properties.find((p) => p.type === "TITLE")!;
    const otherProps = properties.filter((p) => p.type !== "TITLE");

    return (
        <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-sm">
                <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800">
                        {/* Title column */}
                        <th className="w-64 border-r border-neutral-200 px-3 py-2 text-left font-medium dark:border-neutral-800">
                            {titleProp && (
                                <PropertyHeader
                                    property={titleProp}
                                    dbId={initial.id}
                                    canEdit={canEdit}
                                    onRename={onRename}
                                    onChangeType={onChangeType}
                                    onDelete={onDeleteProperty}
                                />
                            )}
                        </th>

                        {/* Other property columns */}
                        {otherProps.map((prop) => (
                            <th
                                key={prop.id}
                                className="min-w-[140px] border-r border-neutral-200 px-3 py-2 text-left font-medium dark:border-neutral-800"
                            >
                                <PropertyHeader
                                    property={prop}
                                    dbId={initial.id}
                                    canEdit={canEdit}
                                    onRename={onRename}
                                    onChangeType={onChangeType}
                                    onDelete={onDeleteProperty}
                                />
                            </th>
                        ))}

                        {/* Add property */}
                        {canEdit && (
                            <th className="px-2 py-2">
                                <button
                                    onClick={addProperty}
                                    className="flex items-center gap-1 rounded px-2 py-1 text-xs text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                    Propriedade
                                </button>
                            </th>
                        )}
                    </tr>
                </thead>

                <tbody>
                    {rows.map((row) => (
                        <tr
                            key={row.id}
                            className="group border-b border-neutral-100 hover:bg-neutral-50 dark:border-neutral-800/50 dark:hover:bg-neutral-800/30"
                        >
                            {/* Title cell */}
                            <td className="border-r border-neutral-200 px-1 dark:border-neutral-800">
                                <div className="flex items-center gap-1">
                                    <CellRenderer
                                        dbId={initial.id}
                                        property={titleProp}
                                        value={getCellValue(row, titleProp?.id ?? "")}
                                        canEdit={canEdit}
                                        onChange={(v) => setCellValue(row.id, titleProp.id, v)}
                                        onUpdatePropertyConfig={onUpdatePropertyConfig}
                                    />
                                    {canEdit && (
                                        <button
                                            onClick={() => deleteRow(row.id)}
                                            className={clsx(
                                                "shrink-0 rounded p-0.5 text-neutral-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                                            )}
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>
                            </td>

                            {/* Other cells */}
                            {otherProps.map((prop) => (
                                <td key={prop.id} className="border-r border-neutral-200 px-1 dark:border-neutral-800">
                                    <CellRenderer
                                        dbId={initial.id}
                                        property={prop}
                                        value={getCellValue(row, prop.id)}
                                        canEdit={canEdit}
                                        onChange={(v) => setCellValue(row.id, prop.id, v)}
                                        onUpdatePropertyConfig={onUpdatePropertyConfig}
                                    />
                                </td>
                            ))}

                            {canEdit && <td />}
                        </tr>
                    ))}
                </tbody>
            </table>

            {/* Add row */}
            {canEdit && (
                <button
                    onClick={addRow}
                    className="flex w-full items-center gap-2 border-b border-neutral-100 px-4 py-2 text-sm text-neutral-400 hover:bg-neutral-50 dark:border-neutral-800/50 dark:hover:bg-neutral-800/30"
                >
                    <Plus className="h-4 w-4" />
                    Nova linha
                </button>
            )}

            {rows.length === 0 && !canEdit && (
                <p className="px-4 py-8 text-center text-sm text-neutral-400">Nenhuma linha ainda.</p>
            )}
        </div>
    );
}
