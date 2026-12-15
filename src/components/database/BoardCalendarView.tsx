"use client";

import { useId, useState } from "react";
import { DndContext, DragOverlay, type DragEndEvent } from "@dnd-kit/core";
import { CalendarPlus, ChevronLeft, ChevronRight } from "lucide-react";
import { clsx } from "clsx";
import type { DbRow } from "@/types/database";
import { SELECT_COLOR_CLASSES } from "@/types/database";
import { cardStatus, cellValue, isDoneColumn } from "@/lib/cards";
import { DAY_NAMES, DayCell, MONTH_NAMES, dayKey, detectDay, monthCells, useCalendarSensors, useChipDrag } from "@/components/calendar/calendar-dnd";
import type { DatabaseController } from "./useDatabase";

/** Quantos cards cabem num dia antes do "+N mais". */
const PER_DAY = 4;

interface BoardCalendarViewProps {
    db: DatabaseController;
    /** Cards depois dos filtros. */
    rows: DbRow[];
    canEdit: boolean;
    onOpenCard: (rowId: string) => void;
}

/** Os cards do quadro no dia do Prazo. Arrastar muda o prazo; clicar num dia cria um card nele. */
export function BoardCalendarView({ db, rows, canEdit, onOpenCard }: BoardCalendarViewProps) {
    const [year, setYear] = useState(() => new Date().getFullYear());
    const [month, setMonth] = useState(() => new Date().getMonth());
    /** Dia em que a pessoa está digitando o nome de um card novo. */
    const [adding, setAdding] = useState<string | null>(null);
    /** Dias abertos por inteiro, depois de clicar em "+N mais". */
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const [dragging, setDragging] = useState<string | null>(null);
    const sensors = useCalendarSensors();
    const dndId = useId();

    const dateProp = db.properties.find((p) => p.type === "DATE");
    const titleId = db.properties.find((p) => p.type === "TITLE")?.id ?? "";
    // Card criado no calendário entra na primeira coluna do quadro que não é de concluídos, como "A fazer".
    const statusProp = db.properties.find((p) => p.type === "SELECT");
    const firstStatus = statusProp?.config?.options?.find((o) => !isDoneColumn(o));

    if (!dateProp) {
        return (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-300 py-12 text-center dark:border-neutral-700">
                <p className="text-sm text-neutral-500">O calendário mostra os cards pelo prazo, e esta tabela não tem um campo de data.</p>
                {canEdit && (
                    <button
                        onClick={() => db.addProperty("Prazo", "DATE")}
                        className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
                    >
                        <CalendarPlus className="h-4 w-4" />
                        Adicionar campo Prazo
                    </button>
                )}
            </div>
        );
    }
    const dateId = dateProp.id;

    const byDay = new Map<string, DbRow[]>();
    let undated = 0;
    for (const row of rows) {
        const due = cellValue(row, dateId);
        if (typeof due !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(due)) { undated++; continue; }
        byDay.set(due, [...(byDay.get(due) ?? []), row]);
    }

    const today = new Date();
    const todayKey = dayKey(today.getFullYear(), today.getMonth(), today.getDate());

    function goMonth(delta: number) {
        const d = new Date(year, month + delta, 1);
        setYear(d.getFullYear());
        setMonth(d.getMonth());
    }

    async function createCard(date: string, title: string) {
        setAdding(null);
        if (!title.trim()) return;
        await db.addRow([
            { propertyId: titleId, value: title.trim() },
            { propertyId: dateId, value: date },
            ...(statusProp && firstStatus ? [{ propertyId: statusProp.id, value: firstStatus.id }] : []),
        ]);
    }

    function onDragEnd({ active, over }: DragEndEvent) {
        setDragging(null);
        if (!over) return;
        const rowId = String(active.id);
        const date = String(over.id);
        const row = db.rows.find((r) => r.id === rowId);
        if (row && cellValue(row, dateId) !== date) void db.setCellValue(rowId, dateId, date);
    }

    const titleOf = (row: DbRow) => String(cellValue(row, titleId) ?? "") || "Sem título";
    const draggingRow = dragging ? db.rows.find((r) => r.id === dragging) : undefined;

    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
                <button onClick={() => goMonth(-1)} aria-label="Mês anterior" className="rounded-lg p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800">
                    <ChevronLeft className="h-4 w-4" />
                </button>
                <h3 className="min-w-36 text-center font-semibold">{MONTH_NAMES[month]} {year}</h3>
                <button onClick={() => goMonth(1)} aria-label="Próximo mês" className="rounded-lg p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800">
                    <ChevronRight className="h-4 w-4" />
                </button>
                <button
                    onClick={() => { setYear(today.getFullYear()); setMonth(today.getMonth()); }}
                    className="rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                >
                    Hoje
                </button>
                <p className="text-xs text-neutral-400">
                    Pelo campo &ldquo;{dateProp.name}&rdquo;
                    {undated > 0 && ` · ${undated} ${undated === 1 ? "card sem data" : "cards sem data"}`}
                    {canEdit && " · arraste para mudar a data, clique num dia para criar"}
                </p>
            </div>

            <div className="overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
                <div className="grid grid-cols-7 border-b border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900">
                    {DAY_NAMES.map((d) => (
                        <div key={d} className="py-2 text-center text-xs font-semibold uppercase tracking-wide text-neutral-500">{d}</div>
                    ))}
                </div>
                <DndContext
                    id={dndId}
                    sensors={sensors}
                    collisionDetection={detectDay}
                    onDragStart={({ active }) => setDragging(String(active.id))}
                    onDragEnd={onDragEnd}
                    onDragCancel={() => setDragging(null)}
                >
                    <div className="grid grid-cols-7 divide-x divide-y divide-neutral-100 dark:divide-neutral-800">
                        {monthCells(year, month).map((day, i) => {
                            if (!day) return <div key={i} className="min-h-[90px] bg-neutral-50/50 dark:bg-neutral-900/20" />;
                            const date = dayKey(year, month, day);
                            const cards = byDay.get(date) ?? [];
                            const shown = expanded.has(date) ? cards : cards.slice(0, PER_DAY);
                            return (
                                <DayCell key={i} date={date} onOpen={canEdit ? () => setAdding(date) : undefined}>
                                    <div
                                        className={clsx(
                                            "mb-1 flex h-6 w-6 items-center justify-center rounded-full text-sm font-medium",
                                            date === todayKey ? "bg-blue-600 text-white" : "text-neutral-700 dark:text-neutral-300"
                                        )}
                                    >
                                        {day}
                                    </div>
                                    <div className="flex flex-col gap-0.5">
                                        {shown.map((row) => (
                                            <CardChip key={row.id} row={row} db={db} title={titleOf(row)} draggable={canEdit} onOpen={() => onOpenCard(row.id)} />
                                        ))}
                                        {cards.length > shown.length && (
                                            <button
                                                onClick={(e) => { e.stopPropagation(); setExpanded((prev) => new Set(prev).add(date)); }}
                                                className="w-fit rounded px-1 text-left text-[10px] text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                                            >
                                                +{cards.length - shown.length} mais
                                            </button>
                                        )}
                                        {adding === date && (
                                            <input
                                                autoFocus
                                                aria-label={`Nome do card para ${day}/${month + 1}`}
                                                placeholder="Nome do card"
                                                onClick={(e) => e.stopPropagation()}
                                                // Enter e Esc só tiram o foco; quem cria (ou desiste, com o nome vazio) é o onBlur.
                                                onKeyDown={(e) => {
                                                    if (e.key === "Escape") e.currentTarget.value = "";
                                                    if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
                                                }}
                                                onBlur={(e) => void createCard(date, e.currentTarget.value)}
                                                className="w-full rounded border border-blue-400 bg-white px-1 py-0.5 text-[11px] outline-none dark:bg-neutral-900"
                                            />
                                        )}
                                    </div>
                                </DayCell>
                            );
                        })}
                    </div>
                    <DragOverlay dropAnimation={null}>
                        {draggingRow && (
                            <div className="w-32 cursor-grabbing truncate rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-[11px] font-medium shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
                                {titleOf(draggingRow)}
                            </div>
                        )}
                    </DragOverlay>
                </DndContext>
            </div>
        </div>
    );
}

function CardChip({ row, db, title, draggable, onOpen }: { row: DbRow; db: DatabaseController; title: string; draggable: boolean; onOpen: () => void }) {
    const { ref, dragProps, isDragging } = useChipDrag(row.id, !draggable);
    const status = cardStatus(row, db.properties);
    const done = status ? isDoneColumn(status) : false;
    return (
        <button
            ref={ref}
            {...dragProps}
            onClick={(e) => { e.stopPropagation(); onOpen(); }}
            title={status ? `${title} · ${status.name}` : title}
            className={clsx(
                "flex w-full min-w-0 items-center gap-1 rounded border border-neutral-200 bg-white px-1 py-0.5 sm:px-1.5 text-left text-[11px] font-medium leading-tight text-neutral-800 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800",
                done && "text-neutral-400 line-through dark:text-neutral-500",
                draggable && "touch-none",
                isDragging && "opacity-40"
            )}
        >
            {status && (
                <span className={clsx("h-2 w-2 shrink-0 rounded-full", SELECT_COLOR_CLASSES[status.color]?.split(" ")[0] ?? "bg-neutral-300")} aria-hidden />
            )}
            <span className="truncate">{title}</span>
        </button>
    );
}
