"use client";

import { useState, useRef } from "react";
import { Type, Hash, CheckSquare, Calendar, List, AlignLeft, Link, Mail, User, Trash2, ChevronDown } from "lucide-react";
import type { DbProperty, PropertyType } from "@/types/database";
import { PROPERTY_TYPE_LABELS } from "@/types/database";
import { Popover } from "@/components/ui/Popover";
import { clsx } from "clsx";

const PROPERTY_ICONS: Record<PropertyType, React.ReactNode> = {
    TITLE: <Type className="h-3.5 w-3.5" />,
    TEXT: <AlignLeft className="h-3.5 w-3.5" />,
    NUMBER: <Hash className="h-3.5 w-3.5" />,
    SELECT: <List className="h-3.5 w-3.5" />,
    MULTI_SELECT: <List className="h-3.5 w-3.5" />,
    DATE: <Calendar className="h-3.5 w-3.5" />,
    CHECKBOX: <CheckSquare className="h-3.5 w-3.5" />,
    URL: <Link className="h-3.5 w-3.5" />,
    EMAIL: <Mail className="h-3.5 w-3.5" />,
    PERSON: <User className="h-3.5 w-3.5" />,
};

interface PropertyMenuProps {
    property: DbProperty;
    dbId: string;
    canEdit: boolean;
    onRename: (id: string, name: string) => void;
    onChangeType: (id: string, type: PropertyType) => void;
    onDelete: (id: string) => void;
}

export function PropertyHeader({
    property, dbId, canEdit, onRename, onChangeType, onDelete,
}: PropertyMenuProps) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState(property.name);
    /** Nome ao abrir o menu: fechar sem mexer não desfaz o nome que outra pessoa deu nesse meio-tempo. */
    const [original, setOriginal] = useState("");
    const ref = useRef<HTMLDivElement>(null);
    const url = `/api/databases/${dbId}/properties/${property.id}`;

    function patch(data: { name?: string; type?: PropertyType }) {
        return fetch(url, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
        });
    }

    function toggle() {
        if (open) return close();
        setName(property.name);
        setOriginal(property.name);
        setOpen(true);
    }

    /** Fecha o menu e salva o nome, se mudou. */
    async function close() {
        setOpen(false);
        const next = name.trim();
        if (!next || next === original) return;
        const res = await patch({ name: next });
        if (res.ok) onRename(property.id, next);
    }

    async function changeType(type: PropertyType) {
        close();
        const res = await patch({ type });
        if (res.ok) onChangeType(property.id, type);
    }

    async function deleteProperty() {
        setOpen(false);
        const res = await fetch(url, { method: "DELETE" });
        if (res.ok) onDelete(property.id);
    }

    return (
        <div ref={ref} className="flex items-center gap-1">
            <span className="text-neutral-400">{PROPERTY_ICONS[property.type]}</span>

            <button
                onClick={toggle}
                disabled={!canEdit}
                className="flex flex-1 items-center gap-1 truncate text-xs font-medium"
            >
                <span className="truncate">{property.name}</span>
                {canEdit && <ChevronDown className="h-3 w-3 shrink-0 text-neutral-400" />}
            </button>

            {open && (
                <Popover anchorRef={ref} onClose={close} className="w-52 py-1">
                    <div className="px-3 py-2">
                        <input
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") close(); }}
                            className="w-full rounded border border-neutral-200 bg-transparent px-2 py-1 text-xs outline-none focus:border-blue-500 dark:border-neutral-700"
                            placeholder="Nome da propriedade"
                        />
                    </div>

                    {property.type !== "TITLE" && (
                        <>
                            <div className="border-t border-neutral-100 dark:border-neutral-800">
                                <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">Tipo</p>
                                {(Object.entries(PROPERTY_TYPE_LABELS) as [PropertyType, string][])
                                    .filter(([t]) => t !== "TITLE")
                                    .map(([type, label]) => (
                                        <button
                                            key={type}
                                            onClick={() => changeType(type)}
                                            className={clsx(
                                                "flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-neutral-100 dark:hover:bg-neutral-800",
                                                property.type === type && "text-blue-600"
                                            )}
                                        >
                                            {PROPERTY_ICONS[type]}
                                            {label}
                                        </button>
                                    ))}
                            </div>

                            <div className="border-t border-neutral-100 pt-1 dark:border-neutral-800">
                                <button
                                    onClick={deleteProperty}
                                    className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20"
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Excluir propriedade
                                </button>
                            </div>
                        </>
                    )}
                </Popover>
            )}
        </div>
    );
}
