"use client";

import { useState, useRef, useEffect } from "react";
import { Type, Hash, CheckSquare, Calendar, List, AlignLeft, Link, Mail, Trash2, ChevronDown } from "lucide-react";
import type { DbProperty, PropertyType } from "@/types/database";
import { PROPERTY_TYPE_LABELS } from "@/types/database";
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
};

interface PropertyMenuProps {
    property: DbProperty;
    dbId: string;
    onRename: (id: string, name: string) => void;
    onChangeType: (id: string, type: PropertyType) => void;
    onDelete: (id: string) => void;
}

export function PropertyHeader({
    property, dbId, onRename, onChangeType, onDelete,
}: PropertyMenuProps) {
    const [open, setOpen] = useState(false);
    const [editingName, setEditingName] = useState(false);
    const [name, setName] = useState(property.name);
    const ref = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => { setName(property.name); }, [property.name]);

    useEffect(() => {
        if (!open) return;
        function handler(e: MouseEvent) {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        }
        document.addEventListener("mousedown", handler);
        return () => document.removeEventListener("mousedown", handler);
    }, [open]);

    useEffect(() => {
        if (editingName) inputRef.current?.select();
    }, [editingName]);

    async function commitRename() {
        setEditingName(false);
        if (name.trim() && name.trim() !== property.name) {
            await fetch(`/api/databases/${dbId}/properties/${property.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: name.trim() }),
            });
            onRename(property.id, name.trim());
        }
    }

    async function changeType(type: PropertyType) {
        setOpen(false);
        await fetch(`/api/databases/${dbId}/properties/${property.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type }),
        });
        onChangeType(property.id, type);
    }

    async function deleteProperty() {
        setOpen(false);
        await fetch(`/api/databases/${dbId}/properties/${property.id}`, { method: "DELETE" });
        onDelete(property.id);
    }

    return (
        <div ref={ref} className="relative flex items-center gap-1">
            <span className="text-neutral-400">{PROPERTY_ICONS[property.type]}</span>

            {editingName ? (
                <input
                    ref={inputRef}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") commitRename(); }}
                    className="w-full bg-transparent text-xs font-medium outline-none"
                />
            ) : (
                <button
                    onClick={() => setOpen((v) => !v)}
                    className="flex flex-1 items-center gap-1 truncate text-xs font-medium"
                >
                    <span className="truncate">{property.name}</span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-neutral-400" />
                </button>
            )}

            {open && (
                <div className="absolute left-0 top-full z-50 mt-1 w-52 rounded-xl border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
                    <div className="px-3 py-2">
                        <input
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") { setOpen(false); commitRename(); } }}
                            onBlur={() => { setEditingName(false); if (name.trim() !== property.name) commitRename(); }}
                            className="w-full rounded border border-neutral-200 bg-transparent px-2 py-1 text-xs outline-none focus:border-blue-500 dark:border-neutral-700"
                            placeholder="Nome da propriedade"
                        />
                    </div>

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

                    {property.type !== "TITLE" && (
                        <div className="border-t border-neutral-100 dark:border-neutral-800 pt-1">
                            <button
                                onClick={deleteProperty}
                                className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20"
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                                Excluir propriedade
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
