"use client";

import { useEffect, useId, useState } from "react";
import {
    closestCorners, DndContext, DragOverlay, KeyboardCode, KeyboardSensor, MouseSensor, pointerWithin, TouchSensor,
    useDroppable, useSensor, useSensors,
    type CollisionDetection, type DragEndEvent, type DragOverEvent, type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ListChecks, Plus, Repeat } from "lucide-react";
import type { DbProperty, DbRow, SelectOption } from "@/types/database";
import { SELECT_COLOR_CLASSES } from "@/types/database";
import { Avatar } from "@/components/ui/Avatar";
import { ColumnMenu } from "./ColumnMenu";
import { formatDate, selectedPeople } from "./CellRenderer";
import { CARD_REPEAT_LABELS, isCardRepeat } from "@/lib/card-repeat";
import { CARDS_PER_PAGE, cellValue, splitColumn } from "@/lib/cards";
import type { DatabaseController } from "./useDatabase";
import { clsx } from "clsx";

const NO_STATUS = "sem-status";

/** Cards de cada coluna: id da coluna → ids das linhas, na ordem. */
type Board = Record<string, string[]>;

interface KanbanViewProps {
    db: DatabaseController;
    /** Cards que passaram pelos filtros. */
    rows: DbRow[];
    canEdit: boolean;
    onOpenCard: (rowId: string) => void;
}

export function KanbanView({ db, rows, canEdit, onOpenCard }: KanbanViewProps) {
    const status = db.properties.find((p) => p.type === "SELECT");

    if (!status) {
        return (
            <p className="px-4 py-12 text-center text-sm text-neutral-400">
                O quadro precisa de um campo do tipo Seleção. Adicione um na visão Tabela.
            </p>
        );
    }
    return <KanbanBoard db={db} rows={rows} canEdit={canEdit} status={status} onOpenCard={onOpenCard} />;
}

function groupRows(rows: DbRow[], status: DbProperty, options: SelectOption[]): Board {
    const board: Board = { [NO_STATUS]: [] };
    for (const option of options) board[option.id] = [];
    for (const row of rows) {
        const value = cellValue(row, status.id);
        const column = typeof value === "string" && value in board ? value : NO_STATUS;
        board[column].push(row.id);
    }
    return board;
}

function columnOf(board: Board, id: string) {
    return id in board ? id : Object.keys(board).find((column) => board[column].includes(id));
}

/** Encaixa o card na ordem geral ao lado do vizinho de coluna, sem embaralhar as outras linhas. */
function reorder(rows: DbRow[], column: string[], rowId: string) {
    const ids = rows.map((r) => r.id).filter((id) => id !== rowId);
    const index = column.indexOf(rowId);
    const previous = column[index - 1];
    const next = column[index + 1];
    const position = previous ? ids.indexOf(previous) + 1 : next ? ids.indexOf(next) : rows.findIndex((r) => r.id === rowId);
    ids.splice(position, 0, rowId);
    return ids;
}

/** Setas para os lados pulam uma coluna; para cima e para baixo, um card. */
const keyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
    const step = event.code === KeyboardCode.Right ? 1 : event.code === KeyboardCode.Left ? -1 : 0;
    if (!step) return sortableKeyboardCoordinates(event, args);
    event.preventDefault();

    const { collisionRect, droppableContainers, droppableRects } = args.context;
    if (!collisionRect) return;
    const columns = droppableContainers
        .getEnabled()
        .filter((container) => !container.data.current?.sortable)
        .flatMap((container) => droppableRects.get(container.id) ?? [])
        .sort((a, b) => a.left - b.left);
    const center = collisionRect.left + collisionRect.width / 2;
    const target = columns[columns.findIndex((c) => center >= c.left && center <= c.right) + step];
    // Um pouco para dentro da coluna, onde fica o primeiro card.
    return target && { x: target.left + 8, y: target.top + 40 };
};

function KanbanBoard({ db, rows, canEdit, status, onOpenCard }: KanbanViewProps & { status: DbProperty }) {
    const dndId = useId();
    const [draft, setDraft] = useState<Board | null>(null);
    const [draggingId, setDraggingId] = useState<string | null>(null);

    /** Quantos cards cada coluna mostra, depois de "Ver mais". */
    const [limits, setLimits] = useState<Record<string, number>>({});
    /** Cards arrastados nesta tela: ficam à vista onde foram soltos, mesmo além do limite da coluna. */
    const [moved, setMoved] = useState<ReadonlySet<string>>(new Set());

    const { hold } = db;
    useEffect(() => (draggingId ? hold() : undefined), [draggingId, hold]);

    const options = status.config?.options ?? [];
    const board = draft ?? groupRows(rows, status, options);
    const fullBoard = groupRows(db.rows, status, options);
    const rowsById = new Map(db.rows.map((r) => [r.id, r]));
    const titleId = db.properties.find((p) => p.type === "TITLE")?.id ?? "";
    const draggingRow = draggingId ? rowsById.get(draggingId) : undefined;

    const keepVisible = new Set([...db.created, ...moved]);
    const split = (column: string, ids: string[]) => splitColumn(ids, limits[column] ?? CARDS_PER_PAGE, keepVisible);

    const columns = [
        ...options,
        // "Sem status" só aparece quando tem cards, ou durante o arraste, para poder receber um.
        ...(board[NO_STATUS].length > 0 || draft || options.length === 0 ? [{ id: NO_STATUS, name: "Sem status", color: "gray" }] : []),
    ];

    const sensors = useSensors(
        useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
        // Espaço pega e solta o card; Enter fica livre para abri-lo.
        useSensor(KeyboardSensor, {
            coordinateGetter: keyboardCoordinates,
            scrollBehavior: "auto", // a rolagem suave ainda estaria em curso na tecla seguinte
            keyboardCodes: { start: [KeyboardCode.Space], cancel: [KeyboardCode.Esc], end: [KeyboardCode.Space, KeyboardCode.Enter] },
        })
    );

    const detectCollision: CollisionDetection = (args) => {
        const hits = pointerWithin(args);
        if (hits.length === 0) return closestCorners(args);
        const cards = hits.filter((hit) => !(hit.id in board));
        return cards.length > 0 ? cards : hits;
    };

    function onDragOver({ active, over }: DragOverEvent) {
        if (!over) return;
        const rowId = String(active.id);
        const overId = String(over.id);
        setDraft((prev) => {
            if (!prev) return prev;
            const from = columnOf(prev, rowId);
            const to = columnOf(prev, overId);
            if (!from || !to || from === to) return prev;
            const target = [...prev[to]];
            // Solto no espaço vazio da coluna, entra depois do último card à vista, e não dos que estão em "Ver mais".
            const { top, bottom } = split(to, target);
            const last = bottom.at(-1) ?? top.at(-1);
            const end = last ? target.indexOf(last) + 1 : 0;
            target.splice(overId === to ? end : target.indexOf(overId), 0, rowId);
            return { ...prev, [from]: prev[from].filter((id) => id !== rowId), [to]: target };
        });
    }

    function onDragEnd({ active, over }: DragEndEvent) {
        const rowId = String(active.id);
        const column = draft && columnOf(draft, rowId);
        if (over && draft && column) {
            let cards = draft[column];
            const overIndex = cards.indexOf(String(over.id));
            if (overIndex >= 0) cards = arrayMove(cards, cards.indexOf(rowId), overIndex);

            const before = groupRows(rows, status, options);
            if (cards.join() !== before[column].join()) {
                const index = cards.indexOf(rowId);
                db.moveRow(rowId, status.id, column === NO_STATUS ? null : column, reorder(db.rows, cards, rowId), {
                    afterId: cards[index - 1],
                    beforeId: cards[index + 1],
                });
            }
        }
        stopDragging();
    }

    function stopDragging() {
        setDraft(null);
        setDraggingId(null);
    }

    function addCard(column: string, title: string) {
        db.addRow([
            { propertyId: titleId, value: title },
            ...(column === NO_STATUS ? [] : [{ propertyId: status.id, value: column }]),
        ]);
    }

    function renderCard(id: string) {
        const row = rowsById.get(id);
        return row && (
            <SortableCard key={id} id={id} canEdit={canEdit && db.complete} onOpen={() => onOpenCard(id)}>
                <CardFace db={db} row={row} titleId={titleId} />
            </SortableCard>
        );
    }

    return (
        <DndContext
            id={dndId}
            sensors={sensors}
            collisionDetection={detectCollision}
            onDragStart={({ active }) => {
                setDraft(board);
                setDraggingId(String(active.id));
                setMoved((prev) => new Set(prev).add(String(active.id)));
            }}
            onDragOver={onDragOver}
            onDragEnd={onDragEnd}
            onDragCancel={stopDragging}
        >
            {/* No celular, uma coluna por tela: o deslize para na próxima. Durante o arraste o encaixe sai, para não brigar com a rolagem automática. */}
            <div className={clsx("flex items-start gap-3 overflow-x-auto pb-4", !draggingId && "snap-x snap-mandatory sm:snap-none")}>
                {columns.map((column) => {
                    const { top, bottom, hidden } = split(column.id, board[column.id]);
                    return (
                        <Column
                            key={column.id}
                            column={column}
                            cardIds={[...top, ...bottom]}
                            total={board[column.id].length}
                            menu={canEdit && column.id !== NO_STATUS && (
                                <ColumnMenu
                                    column={column}
                                    isFirst={options[0]?.id === column.id}
                                    isLast={options[options.length - 1]?.id === column.id}
                                    cardCount={fullBoard[column.id].length}
                                    onChange={(change) => db.changeOption(status.id, change)}
                                />
                            )}
                        >
                            {top.map(renderCard)}
                            {hidden > 0 && (
                                <button
                                    onClick={() => setLimits((prev) => ({ ...prev, [column.id]: (prev[column.id] ?? CARDS_PER_PAGE) + CARDS_PER_PAGE }))}
                                    aria-label={`Ver mais cards de ${column.name}, ${hidden} ocultos`}
                                    className="w-full rounded-lg px-2 py-1.5 text-xs font-medium text-blue-600 hover:bg-neutral-200 dark:text-blue-400 dark:hover:bg-neutral-800"
                                >
                                    Ver mais ({hidden})
                                </button>
                            )}
                            {bottom.map(renderCard)}
                            {canEdit && <InlineAdd label="Adicionar card" onAdd={(title) => addCard(column.id, title)} />}
                        </Column>
                    );
                })}
                {canEdit && (
                    <div className={clsx(COLUMN_WIDTH, "shrink-0 snap-start")}>
                        <InlineAdd label="Adicionar coluna" onAdd={(name) => db.addOption(status, name)} />
                    </div>
                )}
            </div>

            <DragOverlay>
                {draggingRow && (
                    // A rotação fica no elemento interno: no externo, ela altera a área medida e confunde o teclado.
                    <div>
                        <div className={clsx(CARD_CLASS, "rotate-2 shadow-lg")}>
                            <CardFace db={db} row={draggingRow} titleId={titleId} />
                        </div>
                    </div>
                )}
            </DragOverlay>
        </DndContext>
    );
}

/** Quase a tela inteira no celular, para a próxima coluna aparecer na beirada. */
const COLUMN_WIDTH = "w-[80vw] max-w-72 sm:w-64";

interface ColumnProps {
    column: SelectOption;
    /** Só os cards à vista. */
    cardIds: string[];
    /** Todos os cards da coluna, contando os que estão em "Ver mais". */
    total: number;
    menu: React.ReactNode;
    children: React.ReactNode;
}

function Column({ column, cardIds, total, menu, children }: ColumnProps) {
    const { setNodeRef } = useDroppable({ id: column.id });

    return (
        <section ref={setNodeRef} aria-label={column.name} className={clsx(COLUMN_WIDTH, "flex shrink-0 snap-start flex-col gap-2 rounded-xl bg-neutral-100 p-2 dark:bg-neutral-900")}>
            <h3 className="flex items-center gap-2 px-1 py-0.5">
                <span className={clsx("truncate rounded px-2 py-0.5 text-xs font-medium", SELECT_COLOR_CLASSES[column.color] ?? SELECT_COLOR_CLASSES.gray)}>
                    {column.name}
                </span>
                <span className="text-xs text-neutral-400">{total}</span>
                {menu}
            </h3>
            <SortableContext items={cardIds} strategy={verticalListSortingStrategy}>
                {children}
            </SortableContext>
        </section>
    );
}

const CARD_CLASS =
    "rounded-lg border border-neutral-200 bg-white p-3 text-left text-sm shadow-sm dark:border-neutral-700 dark:bg-neutral-800";

function SortableCard({ id, canEdit, onOpen, children }: { id: string; canEdit: boolean; onOpen: () => void; children: React.ReactNode }) {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: !canEdit });

    return (
        <div
            ref={setNodeRef}
            {...attributes}
            {...listeners}
            aria-disabled={undefined}
            onClick={onOpen}
            onKeyDown={(e) => {
                if (e.key === "Enter" && !isDragging) onOpen();
                else listeners?.onKeyDown?.(e);
            }}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            className={clsx(CARD_CLASS, "cursor-pointer select-none hover:border-blue-400", isDragging && "opacity-30")}
        >
            {children}
        </div>
    );
}

function CardFace({ db, row, titleId }: { db: DatabaseController; row: DbRow; titleId: string }) {
    const title = cellValue(row, titleId);
    const tags = db.properties.filter((p) => p.type === "MULTI_SELECT").flatMap((p) => {
        const selected = cellValue(row, p.id);
        return Array.isArray(selected) ? (p.config?.options ?? []).filter((o) => selected.includes(o.id)) : [];
    });
    const dates = db.properties
        .filter((p) => p.type === "DATE")
        .map((p) => cellValue(row, p.id))
        .filter((v): v is string => typeof v === "string" && v !== "");
    const people = new Set(db.properties.filter((p) => p.type === "PERSON").flatMap((p) => selectedPeople(db.people, cellValue(row, p.id))));
    const checklist = row.checklist ?? [];
    const checked = checklist.filter((i) => i.done).length;
    const repeat = isCardRepeat(row.repeat) ? CARD_REPEAT_LABELS[row.repeat] : null;
    const complete = checklist.length > 0 && checked === checklist.length;

    return (
        <>
            <p className="break-words font-medium">{title ? String(title) : "Sem título"}</p>
            {(tags.length > 0 || dates.length > 0 || people.size > 0 || checklist.length > 0 || repeat) && (
                <div className="mt-2 flex flex-wrap items-center gap-1">
                    {tags.map((tag) => (
                        <span key={tag.id} className={clsx("rounded px-1.5 py-0.5 text-[11px] font-medium", SELECT_COLOR_CLASSES[tag.color] ?? SELECT_COLOR_CLASSES.gray)}>
                            {tag.name}
                        </span>
                    ))}
                    {dates.map((date) => (
                        <span key={date} className="text-[11px] text-neutral-500 dark:text-neutral-400">{formatDate(date)}</span>
                    ))}
                    {repeat && (
                        <span title={`Repete: ${repeat.toLowerCase()}`} className="text-neutral-500 dark:text-neutral-400">
                            <Repeat className="h-3 w-3" aria-hidden />
                        </span>
                    )}
                    {checklist.length > 0 && (
                        <span
                            title={`Checklist: ${checked} de ${checklist.length} feitos`}
                            className={clsx(
                                "flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px]",
                                complete ? "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300" : "text-neutral-500 dark:text-neutral-400"
                            )}
                        >
                            <ListChecks className="h-3 w-3" />
                            {checked}/{checklist.length}
                        </span>
                    )}
                    {people.size > 0 && (
                        <span className="ml-auto flex gap-1">
                            {[...people].map((person) => (
                                <span key={person.id} title={person.name}>
                                    <Avatar name={person.name} color={person.avatarColor} size="sm" />
                                </span>
                            ))}
                        </span>
                    )}
                </div>
            )}
        </>
    );
}

function InlineAdd({ label, onAdd }: { label: string; onAdd: (text: string) => void }) {
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState("");

    function submit() {
        if (text.trim()) onAdd(text.trim());
        setText("");
    }

    if (!editing) {
        return (
            <button
                onClick={() => setEditing(true)}
                className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800"
            >
                <Plus className="h-3.5 w-3.5" />
                {label}
            </button>
        );
    }

    return (
        <input
            autoFocus
            value={text}
            placeholder={label}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => { submit(); setEditing(false); }}
            onKeyDown={(e) => {
                if (e.key === "Enter") submit();
                if (e.key === "Escape") { setText(""); setEditing(false); }
            }}
            className="w-full rounded-lg border border-blue-500 bg-white px-3 py-2 text-sm outline-none dark:bg-neutral-800"
        />
    );
}
