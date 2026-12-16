"use client";

import { useEffect, useState } from "react";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, ListChecks, Trash2 } from "lucide-react";
import { clsx } from "clsx";
import type { ChecklistItem, DbRow } from "@/types/database";
import { MAX_CHECKLIST_ITEMS } from "@/lib/checklist-limits";
import type { DatabaseController } from "./useDatabase";

interface CardChecklistProps {
    db: DatabaseController;
    row: DbRow;
    canEdit: boolean;
}

const isSaving = (item: ChecklistItem) => item.id.startsWith("tmp-");

export function CardChecklist({ db, row, canEdit }: CardChecklistProps) {
    const items = row.checklist ?? [];
    const [adding, setAdding] = useState("");
    const [hideDone, setHideDone] = useState(false);
    const [dragging, setDragging] = useState(false);
    const { hold } = db;
    useEffect(() => (dragging ? hold() : undefined), [dragging, hold]);
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
    );

    if (!canEdit && items.length === 0) return null;

    const done = items.filter((i) => i.done).length;
    const percent = items.length ? Math.round((done / items.length) * 100) : 0;
    const visible = hideDone ? items.filter((i) => !i.done) : items;
    const full = items.length >= MAX_CHECKLIST_ITEMS;

    function add() {
        const text = adding.trim();
        if (!text || full) return;
        setAdding("");
        void db.addChecklistItem(row.id, text);
    }

    function onDragEnd({ active, over }: DragEndEvent) {
        setDragging(false);
        if (!over || active.id === over.id) return;
        const from = items.findIndex((i) => i.id === active.id);
        const to = items.findIndex((i) => i.id === over.id);
        void db.moveChecklistItem(row.id, arrayMove(items, from, to), String(active.id));
    }

    return (
        <section aria-label="Checklist" className="mt-6">
            <div className="mb-2 flex items-center gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                    <ListChecks className="h-4 w-4 text-blue-600" />
                    Checklist
                </h3>
                {items.length > 0 && (
                    <>
                        <span className="text-xs text-neutral-500">{done}/{items.length}</span>
                        {done > 0 && (
                            <button
                                onClick={() => setHideDone((h) => !h)}
                                className="ml-auto rounded px-2 py-0.5 text-xs text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            >
                                {hideDone ? "Mostrar feitos" : "Esconder feitos"}
                            </button>
                        )}
                    </>
                )}
            </div>

            {items.length > 0 && (
                <div
                    role="progressbar"
                    aria-label="Progresso da checklist"
                    aria-valuenow={percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="mb-2 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"
                >
                    <div
                        className={clsx("h-full rounded-full transition-all", percent === 100 ? "bg-green-500" : "bg-blue-500")}
                        style={{ width: `${percent}%` }}
                    />
                </div>
            )}

            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={() => setDragging(true)} onDragEnd={onDragEnd} onDragCancel={() => setDragging(false)}>
                <SortableContext items={visible.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                    <ul className="flex flex-col">
                        {visible.map((item) => (
                            <ChecklistRow key={item.id} item={item} canEdit={canEdit} canDrag={canEdit && !hideDone} db={db} rowId={row.id} />
                        ))}
                    </ul>
                </SortableContext>
            </DndContext>
            {hideDone && done === items.length && <p className="px-1.5 text-xs text-neutral-400">Todos os itens estão feitos.</p>}

            {canEdit && (
                full ? (
                    <p className="mt-1 text-xs text-neutral-400">A checklist chegou ao limite de {MAX_CHECKLIST_ITEMS} itens.</p>
                ) : (
                    <input
                        value={adding}
                        maxLength={500}
                        aria-label="Novo item da checklist"
                        placeholder="Adicionar item…"
                        onChange={(e) => setAdding(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") { e.preventDefault(); add(); }
                            if (e.key === "Escape" && adding) { e.preventDefault(); setAdding(""); }
                        }}
                        className="mt-1 w-full rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-neutral-400 hover:border-neutral-200 focus:border-blue-500 dark:hover:border-neutral-700"
                    />
                )
            )}
        </section>
    );
}

function ChecklistRow({ item, canEdit, canDrag, db, rowId }: { item: ChecklistItem; canEdit: boolean; canDrag: boolean; db: DatabaseController; rowId: string }) {
    const saving = isSaving(item);
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: !canDrag || saving });
    const [editing, setEditing] = useState<string | null>(null);
    /** Texto ao abrir a edição: sair sem mexer não desfaz o que outra pessoa mudou nesse meio-tempo. */
    const [original, setOriginal] = useState("");

    function save() {
        const text = editing?.trim();
        setEditing(null);
        if (text && text !== original) void db.updateChecklistItem(rowId, item, { text });
    }

    return (
        <li
            ref={setNodeRef}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            className={clsx("group flex items-start gap-2 rounded-lg px-1.5 py-1 hover:bg-neutral-50 dark:hover:bg-neutral-800", isDragging && "relative z-10 opacity-70")}
        >
            {canDrag && (
                <button
                    {...attributes}
                    {...listeners}
                    aria-label={`Mover "${item.text}"`}
                    className="mt-0.5 cursor-grab touch-none rounded text-neutral-300 opacity-0 hover:text-neutral-500 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                >
                    <GripVertical className="h-4 w-4" />
                </button>
            )}
            <input
                type="checkbox"
                checked={item.done}
                disabled={!canEdit || saving}
                aria-label={item.text}
                onChange={(e) => void db.updateChecklistItem(rowId, item, { done: e.target.checked })}
                className="mt-1 h-4 w-4 shrink-0 accent-blue-600"
            />
            {editing !== null ? (
                <input
                    autoFocus
                    value={editing}
                    maxLength={500}
                    aria-label="Editar item"
                    onChange={(e) => setEditing(e.target.value)}
                    onBlur={save}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") { e.preventDefault(); save(); }
                        // O Esc desfaz a edição sem fechar a janela do card.
                        if (e.key === "Escape") { e.preventDefault(); setEditing(null); }
                    }}
                    className="min-w-0 flex-1 rounded border border-blue-500 bg-white px-1.5 py-0.5 text-sm outline-none dark:bg-neutral-800"
                />
            ) : (
                <span
                    onClick={() => { if (canEdit && !saving) { setOriginal(item.text); setEditing(item.text); } }}
                    className={clsx(
                        "min-w-0 flex-1 break-words py-0.5 text-sm",
                        item.done && "text-neutral-400 line-through",
                        canEdit && !saving && "cursor-text"
                    )}
                >
                    {item.text}
                </span>
            )}
            {canEdit && !saving && (
                <button
                    onClick={() => void db.deleteChecklistItem(rowId, item)}
                    aria-label={`Excluir "${item.text}"`}
                    className="rounded p-0.5 text-neutral-300 opacity-0 hover:text-red-500 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                >
                    <Trash2 className="h-4 w-4" />
                </button>
            )}
        </li>
    );
}
