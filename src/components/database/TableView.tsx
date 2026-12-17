"use client";

import { useState } from "react";
import { Copy, Plus, Trash2 } from "lucide-react";
import type { DbRow } from "@/types/database";
import { CellRenderer } from "./CellRenderer";
import { PropertyHeader } from "./PropertyMenu";
import { CARDS_PER_PAGE, cellValue, splitColumn } from "@/lib/cards";
import type { DatabaseController } from "./useDatabase";
import { clsx } from "clsx";

interface TableViewProps {
    db: DatabaseController;
    /** Linhas que passaram pelos filtros. */
    rows: DbRow[];
    canEdit: boolean;
}

export function TableView({ db, rows, canEdit }: TableViewProps) {
    const { properties } = db;
    const [limit, setLimit] = useState(CARDS_PER_PAGE);
    const titleProp = properties.find((p) => p.type === "TITLE")!;
    const otherProps = properties.filter((p) => p.type !== "TITLE");

    // Como nas colunas do quadro: as linhas criadas nesta tela aparecem sempre, mesmo além do limite.
    const { top, bottom, hidden } = splitColumn(rows.map((r) => r.id), limit, db.created);
    const rowsById = new Map(rows.map((r) => [r.id, r]));

    function renderRow(id: string) {
        const row = rowsById.get(id)!;
        return (
            <tr
                key={row.id}
                className="group border-b border-neutral-100 hover:bg-neutral-50 dark:border-neutral-800/50 dark:hover:bg-neutral-800/30"
            >
                {/* Title cell */}
                <td className="border-r border-neutral-200 px-1 dark:border-neutral-800">
                    <div className="flex items-center gap-1">
                        <CellRenderer
                            dbId={db.id}
                            people={db.people}
                            property={titleProp}
                            value={cellValue(row, titleProp?.id ?? "")}
                            canEdit={canEdit}
                            onChange={(v) => db.setCellValue(row.id, titleProp.id, v)}
                            onUpdatePropertyConfig={db.updatePropertyConfig}
                        />
                        {canEdit && (
                            <button
                                onClick={() => db.duplicateRow(row.id)}
                                aria-label="Duplicar linha"
                                title="Duplicar linha"
                                className="shrink-0 rounded p-0.5 text-neutral-300 hover:text-neutral-600 opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 transition-opacity"
                            >
                                <Copy className="h-3.5 w-3.5" />
                            </button>
                        )}
                        {canEdit && (
                            <button
                                onClick={() => db.deleteRow(row.id)}
                                aria-label="Mover linha para a lixeira"
                                title="Mover linha para a lixeira"
                                className={clsx(
                                    "shrink-0 rounded p-0.5 text-neutral-300 hover:text-red-500 opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 transition-opacity"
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
                            dbId={db.id}
                            people={db.people}
                            property={prop}
                            value={cellValue(row, prop.id)}
                            canEdit={canEdit}
                            onChange={(v) => db.setCellValue(row.id, prop.id, v)}
                            onUpdatePropertyConfig={db.updatePropertyConfig}
                        />
                    </td>
                ))}

                {canEdit && <td />}
            </tr>
        );
    }

    return (
        <div className="w-full">
            <div className="w-full overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                    <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800">
                            {/* Title column */}
                            <th className="w-64 border-r border-neutral-200 px-3 py-2 text-left font-medium dark:border-neutral-800">
                                {titleProp && (
                                    <PropertyHeader
                                        property={titleProp}
                                        dbId={db.id}
                                        canEdit={canEdit}
                                        onRename={db.renameProperty}
                                        onChangeType={db.changePropertyType}
                                        onDelete={db.removeProperty}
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
                                        dbId={db.id}
                                        canEdit={canEdit}
                                        onRename={db.renameProperty}
                                        onChangeType={db.changePropertyType}
                                        onDelete={db.removeProperty}
                                    />
                                </th>
                            ))}

                            {/* Add property */}
                            {canEdit && (
                                <th className="px-2 py-2">
                                    <button
                                        onClick={() => db.addProperty()}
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
                        {top.map(renderRow)}
                        {hidden > 0 && (
                            <tr className="border-b border-neutral-100 dark:border-neutral-800/50">
                                <td colSpan={properties.length + (canEdit ? 1 : 0)}>
                                    <button
                                        onClick={() => setLimit((prev) => prev + CARDS_PER_PAGE)}
                                        aria-label={`Ver mais linhas, ${hidden} ocultas`}
                                        className="w-full px-4 py-2 text-left text-sm font-medium text-blue-600 hover:bg-neutral-50 dark:text-blue-400 dark:hover:bg-neutral-800/30"
                                    >
                                        {/* Acompanha a rolagem para o lado, para não sumir em tela estreita. */}
                                        <span className="sticky left-4">Ver mais ({hidden})</span>
                                    </button>
                                </td>
                            </tr>
                        )}
                        {bottom.map(renderRow)}
                    </tbody>
                </table>
            </div>

            {/* Add row */}
            {canEdit && (
                <button
                    onClick={() => db.addRow()}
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
