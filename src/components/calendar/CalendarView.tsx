"use client";

import { useState, useEffect, useId, useRef, useSyncExternalStore } from "react";
import { DndContext, DragOverlay, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus, X, Trash2, FileText, ArrowUpRight, SquareCheck, Square, Repeat } from "lucide-react";
import { clsx } from "clsx";
import { DAY_HEIGHT, DAY_NAMES, DayCell, DayDots, MONTH_NAMES, dayKey, dayTitle, detectDay, monthCells, pad, useCalendarSensors, useChipDrag, useIsPhone } from "./calendar-dnd";

interface LinkedPage {
    id: string;
    title: string;
    icon?: string | null;
}

interface CalendarEvent {
    id: string;
    title: string;
    description?: string | null;
    startAt: string;
    endAt?: string | null;
    allDay: boolean;
    color: string;
    /** null: a conta foi excluída. */
    createdBy: { id: string; name: string } | null;
    page: LinkedPage | null;
    remindMinutes: number | null;
    remindEveryone: boolean;
    repeat: string | null;
    repeatUntil: string | null;
    /** Nas repetições: o início desta vez (igual a startAt) e o do evento original. */
    occurrence?: string | null;
    seriesStartAt?: string;
}

/** Card de um quadro com prazo no mês. Abre o card no quadro. */
interface CalendarCard {
    id: string;
    title: string;
    due: string;
    done: boolean;
    page: LinkedPage;
    databaseId: string;
    datePropertyId: string;
}

/** A escolha de mostrar ou não os cards fica guardada neste navegador, e vale em todos os calendários abertos. */
const SHOW_CARDS_KEY = "calendar:showCards";
const showCardsListeners = new Set<() => void>();
const showCardsStore = {
    subscribe(listener: () => void) {
        showCardsListeners.add(listener);
        return () => showCardsListeners.delete(listener);
    },
    get: () => localStorage.getItem(SHOW_CARDS_KEY) !== "0",
    set(show: boolean) {
        localStorage.setItem(SHOW_CARDS_KEY, show ? "1" : "0");
        showCardsListeners.forEach((l) => l());
    },
};

const COLORS = [
    { value: "blue", label: "Azul", bg: "bg-blue-500", light: "bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200" },
    { value: "green", label: "Verde", bg: "bg-green-500", light: "bg-green-100 text-green-800 dark:bg-green-900/60 dark:text-green-200" },
    { value: "red", label: "Vermelho", bg: "bg-red-500", light: "bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-200" },
    { value: "yellow", label: "Amarelo", bg: "bg-yellow-400", light: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/60 dark:text-yellow-200" },
    { value: "purple", label: "Roxo", bg: "bg-purple-500", light: "bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-200" },
    { value: "pink", label: "Rosa", bg: "bg-pink-500", light: "bg-pink-100 text-pink-800 dark:bg-pink-900/60 dark:text-pink-200" },
    { value: "orange", label: "Laranja", bg: "bg-orange-500", light: "bg-orange-100 text-orange-800 dark:bg-orange-900/60 dark:text-orange-200" },
];


interface CalendarViewProps {
    workspaceId: string;
    pageId?: string;
    currentUserId: string;
    canEdit: boolean;
    /** Proprietário ou admin: pode mudar a data de eventos criados por outras pessoas. */
    canModerate?: boolean;
    /** Mês aberto de início, "2026-12", e evento a abrir quando carregar: vindos do lembrete no sino. */
    initialMonth?: string;
    openEventId?: string;
    /** Início da repetição a abrir, quando o evento se repete. */
    openEventStart?: string;
}

interface EventForm {
    title: string;
    description: string;
    startAt: string;
    endAt: string;
    allDay: boolean;
    color: string;
    /** Página ligada ao evento; vazio é nenhuma. */
    pageId: string;
    /** Minutos antes do início para avisar no sino; vazio é sem lembrete. */
    remind: string;
    remindEveryone: boolean;
    /** "" não repete; senão DAILY, WEEKLY, MONTHLY ou YEARLY. */
    repeat: string;
    /** Último dia da repetição, "2027-03-31"; vazio é sem fim. */
    repeatUntil: string;
}

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** As opções de repetição dizem o dia, tirado do início do evento: "Toda semana (quinta)". */
function repeatOptions(startAt: string) {
    const d = startAt ? new Date(startAt) : null;
    const valid = d && !Number.isNaN(d.getTime());
    return [
        { value: "", label: "Não repete" },
        { value: "DAILY", label: "Todo dia" },
        { value: "WEEKLY", label: valid ? `Toda semana (${WEEKDAYS[d.getDay()]})` : "Toda semana" },
        { value: "MONTHLY", label: valid ? `Todo mês (dia ${d.getDate()})` : "Todo mês" },
        { value: "YEARLY", label: valid ? `Todo ano (${pad(d.getDate())}/${pad(d.getMonth() + 1)})` : "Todo ano" },
    ];
}

const REMIND_OPTIONS = [
    { value: "", label: "Sem lembrete" },
    { value: "0", label: "Na hora" },
    { value: "10", label: "10 minutos antes" },
    { value: "30", label: "30 minutos antes" },
    { value: "60", label: "1 hora antes" },
    { value: "1440", label: "1 dia antes" },
];

const EMPTY_FORM: EventForm = {
    title: "",
    description: "",
    startAt: "",
    endAt: "",
    allDay: false,
    color: "blue",
    pageId: "",
    remind: "30",
    remindEveryone: false,
    repeat: "",
    repeatUntil: "",
};

const pageLabel = (p: LinkedPage) => `${p.icon ? `${p.icon} ` : ""}${p.title || "Sem título"}`;

const EVENT_CHIP = "block w-full truncate rounded px-1 py-0.5 sm:px-1.5 text-left text-[11px] font-medium leading-tight";
const CARD_CHIP =
    "block w-full truncate rounded border border-dashed border-neutral-300 bg-white px-1 py-0.5 sm:px-1.5 text-left text-[11px] font-medium leading-tight text-neutral-700 hover:bg-neutral-100 dark:border-neutral-600 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800";

/** Diferença em dias entre a data local de `iso` e o dia "2026-12-17". */
function daysBetween(iso: string, date: string) {
    const d = new Date(iso);
    const [y, m, day] = date.split("-").map(Number);
    return Math.round((Date.UTC(y, m - 1, day) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86_400_000);
}

function shiftDays(iso: string, days: number) {
    const d = new Date(iso);
    d.setDate(d.getDate() + days);
    return d.toISOString();
}

export function CalendarView({ workspaceId, pageId, currentUserId, canEdit, canModerate = false, initialMonth, openEventId, openEventStart }: CalendarViewProps) {
    const start = /^\d{4}-\d{2}$/.test(initialMonth ?? "") ? initialMonth!.split("-").map(Number) : null;
    const [year, setYear] = useState(() => start?.[0] ?? new Date().getFullYear());
    const [month, setMonth] = useState(() => (start ? start[1] - 1 : new Date().getMonth()));
    /** O evento do lembrete abre uma vez só, e não de novo a cada mês carregado. */
    const pendingOpen = useRef(openEventId);
    const pendingStart = useRef(openEventStart);
    const [events, setEvents] = useState<CalendarEvent[]>([]);
    /** Muda para buscar o mês de novo: depois de salvar um evento que se repete, todas as vezes mudam. */
    const [version, setVersion] = useState(0);
    const [showForm, setShowForm] = useState(false);
    const [form, setForm] = useState<EventForm>(EMPTY_FORM);
    const [activeEvent, setActiveEvent] = useState<CalendarEvent | null>(null);
    const [submitting, setSubmitting] = useState(false);
    /** Páginas do workspace para ligar a um evento. Carregadas na primeira vez que o formulário abre. */
    const [pages, setPages] = useState<LinkedPage[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [cards, setCards] = useState<CalendarCard[]>([]);
    const showCards = useSyncExternalStore(showCardsStore.subscribe, showCardsStore.get, () => true);
    /** Aviso de uma data que não pôde ser mudada ao arrastar. */
    const [notice, setNotice] = useState<string | null>(null);
    const [dragging, setDragging] = useState<string | null>(null);
    /** Logo depois de soltar, o clique que o navegador dispara não deve abrir o evento ou o card. */
    const justDragged = useRef(false);

    const sensors = useCalendarSensors();
    const dndId = useId();
    const isPhone = useIsPhone();
    /** No celular, o dia cuja lista aparece embaixo da grade. */
    const [selectedDay, setSelectedDay] = useState<number>(() => new Date().getDate());

    // As repetições não são arrastadas: mudar um dia só mudaria todos. Para mudar, abra o evento.
    const canDragEvent = (ev: CalendarEvent) => canEdit && !ev.repeat && (ev.createdBy?.id === currentUserId || canModerate);

    function onDragStart({ active }: DragStartEvent) {
        setNotice(null);
        setDragging(String(active.id));
    }

    function onDragEnd({ active, over }: DragEndEvent) {
        setDragging(null);
        justDragged.current = true;
        setTimeout(() => { justDragged.current = false; }, 0);
        if (!over) return;
        const [kind, id] = String(active.id).split(":");
        if (kind === "card") void moveCard(id, String(over.id));
        else void moveEvent(id, String(over.id));
    }

    async function moveCard(id: string, date: string) {
        const card = cards.find((c) => c.id === id);
        if (!card || card.due === date) return;
        setCards((prev) => prev.map((c) => (c.id === id ? { ...c, due: date } : c)));
        const res = await fetch(`/api/databases/${card.databaseId}/values`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rowId: id, propertyId: card.datePropertyId, value: date }),
        }).catch(() => null);
        if (!res?.ok) {
            setCards((prev) => prev.map((c) => (c.id === id ? { ...c, due: card.due } : c)));
            setNotice(`Não foi possível mudar o prazo de "${card.title}".`);
        }
    }

    async function moveEvent(id: string, date: string) {
        const ev = events.find((e) => e.id === id);
        const days = ev ? daysBetween(ev.startAt, date) : 0;
        if (!ev || days === 0) return;
        const moved = { ...ev, startAt: shiftDays(ev.startAt, days), endAt: ev.endAt ? shiftDays(ev.endAt, days) : null };
        setEvents((prev) => prev.map((e) => (e.id === id ? moved : e)));
        const res = await fetch(`/api/calendar/events/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ startAt: moved.startAt, endAt: moved.endAt }),
        }).catch(() => null);
        if (!res?.ok) {
            setEvents((prev) => prev.map((e) => (e.id === id ? ev : e)));
            setNotice(`Não foi possível mudar a data de "${ev.title}".`);
        }
    }

    useEffect(() => {
        let stale = false;
        const from = `${year}-${pad(month + 1)}-01`;
        const to = `${year}-${pad(month + 1)}-${pad(new Date(year, month + 1, 0).getDate())}`;
        const qs = new URLSearchParams({ workspaceId, from, to, ...(pageId ? { pageId } : {}) });
        fetch(`/api/calendar/cards?${qs}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data: CalendarCard[] | null) => { if (data && !stale) setCards(data); })
            .catch(() => {});
        return () => { stale = true; };
    }, [workspaceId, pageId, year, month]);

    useEffect(() => {
        if (!showForm || pages) return;
        fetch(`/api/pages?workspaceId=${encodeURIComponent(workspaceId)}`)
            .then((res) => (res.ok ? res.json() : []))
            .then((data: (LinkedPage & { deleted: boolean })[]) =>
                setPages(
                    data
                        .filter((p) => !p.deleted)
                        .map(({ id, title, icon }) => ({ id, title, icon }))
                        .sort((a, b) => a.title.localeCompare(b.title, "pt-BR"))
                )
            )
            .catch(() => setPages([]));
    }, [showForm, pages, workspaceId]);

    useEffect(() => {
        // Trocando de mês rápido, a resposta de um mês antigo pode chegar depois: ela é descartada.
        let stale = false;
        const from = new Date(year, month, 1).toISOString();
        const to = new Date(year, month + 1, 0, 23, 59, 59).toISOString();
        const qs = new URLSearchParams({ workspaceId, from, to, ...(pageId ? { pageId } : {}) });
        fetch(`/api/calendar/events?${qs}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data: CalendarEvent[] | null) => {
                if (!data || stale) return;
                setEvents(data);
                const wanted = pendingStart.current;
                const sameStart = (e: CalendarEvent) => !wanted || new Date(e.startAt).getTime() === new Date(wanted).getTime();
                const toOpen =
                    pendingOpen.current &&
                    (data.find((e) => e.id === pendingOpen.current && sameStart(e)) ?? data.find((e) => e.id === pendingOpen.current));
                if (toOpen) {
                    pendingOpen.current = undefined;
                    openEditEvent(toOpen);
                }
            })
            .catch(() => {});
        return () => { stale = true; };
    }, [workspaceId, pageId, year, month, version]);

    function prevMonth() {
        if (month === 0) { setMonth(11); setYear((y) => y - 1); }
        else setMonth((m) => m - 1);
        setSelectedDay(1);
    }
    function nextMonth() {
        if (month === 11) { setMonth(0); setYear((y) => y + 1); }
        else setMonth((m) => m + 1);
        setSelectedDay(1);
    }

    function openNewEvent(day: number) {
        if (!canEdit) return;
        const dateStr = `${year}-${pad(month + 1)}-${pad(day)}`;
        setForm({ ...EMPTY_FORM, pageId: pageId ?? "", startAt: `${dateStr}T09:00`, endAt: `${dateStr}T10:00` });
        setActiveEvent(null);
        setError(null);
        setShowForm(true);
    }

    function openEditEvent(e: CalendarEvent) {
        const toLocal = (iso: string) => {
            const d = new Date(iso);
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        };
        setForm({
            title: e.title,
            description: e.description ?? "",
            startAt: toLocal(e.startAt),
            endAt: e.endAt ? toLocal(e.endAt) : "",
            allDay: e.allDay,
            color: e.color,
            pageId: e.page?.id ?? "",
            remind: e.remindMinutes === null || e.remindMinutes === undefined ? "" : String(e.remindMinutes),
            remindEveryone: e.remindEveryone ?? false,
            repeat: e.repeat ?? "",
            repeatUntil: e.repeatUntil ? toLocal(e.repeatUntil).slice(0, 10) : "",
        });
        setActiveEvent(e);
        setError(null);
        setShowForm(true);
    }

    async function submit() {
        if (!form.title.trim() || !form.startAt) return;
        setSubmitting(true);
        setError(null);
        // O formulário tem a hora local, sem fuso. Convertida aqui, ela vale igual em qualquer servidor.
        const dates = {
            startAt: new Date(form.startAt).toISOString(),
            endAt: form.endAt ? new Date(form.endAt).toISOString() : null,
        };
        // Numa repetição, o formulário mostra esta vez. A mudança de horário vale para todas: o início do
        // evento original anda o mesmo tanto.
        if (activeEvent?.occurrence && activeEvent.seriesStartAt) {
            const shift = new Date(dates.startAt).getTime() - new Date(activeEvent.occurrence).getTime();
            const seriesStart = new Date(new Date(activeEvent.seriesStartAt).getTime() + shift);
            const duration = dates.endAt ? new Date(dates.endAt).getTime() - new Date(dates.startAt).getTime() : null;
            dates.startAt = seriesStart.toISOString();
            dates.endAt = duration === null ? null : new Date(seriesStart.getTime() + duration).toISOString();
        }
        const { remind, repeat, repeatUntil, ...fields } = form;
        const body = {
            ...fields,
            ...dates,
            pageId: form.pageId || null,
            remindMinutes: remind === "" ? null : Number(remind),
            repeat: repeat || null,
            // Até o fim do último dia, no horário de quem escolheu.
            repeatUntil: repeat && repeatUntil ? new Date(`${repeatUntil}T23:59:59.999`).toISOString() : null,
        };
        // No calendário de uma página, um evento ligado a outra página sai da lista.
        const belongsHere = (ev: CalendarEvent) => !pageId || ev.page?.id === pageId;
        try {
            const res = activeEvent
                ? await fetch(`/api/calendar/events/${activeEvent.id}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(body),
                  })
                : await fetch("/api/calendar/events", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ workspaceId, ...body }),
                  });
            if (!res.ok) {
                const data = await res.json().catch(() => null);
                setError(data?.error ?? "Não foi possível salvar o evento.");
                return;
            }
            const ev: CalendarEvent = await res.json();
            // Evento que repete (ou deixou de repetir) muda vários dias: busca o mês de novo.
            if (ev.repeat || activeEvent?.repeat) setVersion((v) => v + 1);
            else setEvents((prev) => {
                const rest = prev.filter((e) => e.id !== ev.id);
                return belongsHere(ev) ? [...rest, ev] : rest;
            });
            setShowForm(false);
            setForm(EMPTY_FORM);
            setActiveEvent(null);
        } finally {
            setSubmitting(false);
        }
    }

    async function deleteEvent(id: string) {
        const res = await fetch(`/api/calendar/events/${id}`, { method: "DELETE" });
        if (res.ok) { setEvents((prev) => prev.filter((e) => e.id !== id)); setShowForm(false); setActiveEvent(null); }
        else setError("Não foi possível excluir o evento.");
    }

    /** Tira só esta vez de um evento que se repete; as outras continuam. */
    async function skipOccurrence(ev: CalendarEvent) {
        const res = await fetch(`/api/calendar/events/${ev.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ skipOccurrence: ev.occurrence }),
        });
        if (!res.ok) { setError("Não foi possível excluir este dia."); return; }
        setEvents((prev) => prev.filter((e) => !(e.id === ev.id && e.startAt === ev.startAt)));
        setShowForm(false);
        setActiveEvent(null);
    }

    // Build calendar grid
    const cells = monthCells(year, month);
    const shownDay = Math.min(selectedDay, new Date(year, month + 1, 0).getDate());

    const today = new Date();

    function eventsForDay(day: number) {
        return events.filter((e) => {
            const d = new Date(e.startAt);
            return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day;
        });
    }

    function cardsForDay(day: number) {
        if (!showCards) return [];
        const date = `${year}-${pad(month + 1)}-${pad(day)}`;
        return cards.filter((c) => c.due === date);
    }

    return (
        <div className="flex flex-col gap-4">
            {}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <button onClick={prevMonth} className="rounded-lg p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800">
                        <ChevronLeft className="h-4 w-4" />
                    </button>
                    <h2 className="text-lg font-semibold">
                        {MONTH_NAMES[month]} {year}
                    </h2>
                    <button onClick={nextMonth} className="rounded-lg p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800">
                        <ChevronRight className="h-4 w-4" />
                    </button>
                    <button
                        onClick={() => { setYear(today.getFullYear()); setMonth(today.getMonth()); setSelectedDay(today.getDate()); }}
                        className="rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    >
                        Hoje
                    </button>
                </div>
                <div className="flex items-center gap-3">
                <label className="flex cursor-pointer items-center gap-1.5 text-sm text-neutral-600 dark:text-neutral-400">
                    <input
                        type="checkbox"
                        checked={showCards}
                        onChange={(e) => showCardsStore.set(e.target.checked)}
                        className="h-4 w-4 accent-blue-600"
                    />
                    Cards com prazo
                </label>
                {canEdit && (
                    <button
                        onClick={() => { setActiveEvent(null); setError(null); setForm({ ...EMPTY_FORM, pageId: pageId ?? "" }); setShowForm(true); }}
                        className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
                    >
                        <Plus className="h-4 w-4" />
                        Novo evento
                    </button>
                )}
                </div>
            </div>

            {notice && (
                <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                    {notice}
                    <button onClick={() => setNotice(null)} aria-label="Fechar aviso" className="rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/40">
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            )}
            {canEdit && (
                <p className="-mt-2 text-xs text-neutral-400">
                    {isPhone ? "Toque num dia para ver os eventos e cards dele." : "Arraste um evento ou card para outro dia para mudar a data."}
                </p>
            )}

            <div className="overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
                {}
                <div className="grid grid-cols-7 border-b border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900">
                    {DAY_NAMES.map((d) => (
                        <div key={d} className="py-2 text-center text-xs font-semibold uppercase tracking-wide text-neutral-500">
                            {d}
                        </div>
                    ))}
                </div>

                {/* Semanas. Eventos e cards podem ser arrastados para outro dia. */}
                <DndContext id={dndId} sensors={sensors} collisionDetection={detectDay} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
                <div className="grid grid-cols-7 divide-x divide-y divide-neutral-100 dark:divide-neutral-800">
                    {cells.map((day, i) => {
                        if (!day) return <div key={i} className={clsx(DAY_HEIGHT, "bg-neutral-50/50 dark:bg-neutral-900/20")} />;
                        const isToday = today.getFullYear() === year && today.getMonth() === month && today.getDate() === day;
                        const dayEvents = eventsForDay(day);
                        const dayCards = cardsForDay(day);
                        const visibleCards = dayCards.slice(0, Math.max(0, 3 - dayEvents.length));
                        const hidden = Math.max(0, dayEvents.length - 3) + dayCards.length - visibleCards.length;
                        return (
                            <DayCell
                                key={i}
                                date={dayKey(year, month, day)}
                                selected={isPhone ? day === shownDay : undefined}
                                onOpen={() => (isPhone ? setSelectedDay(day) : openNewEvent(day))}
                            >
                                <div
                                    className={clsx(
                                        "mb-1 flex h-6 w-6 items-center justify-center rounded-full text-sm font-medium",
                                        isToday ? "bg-blue-600 text-white" : "text-neutral-700 dark:text-neutral-300"
                                    )}
                                >
                                    {day}
                                </div>
                                {isPhone ? (
                                    <DayDots colors={[...dayEvents.map((ev) => colorDotOf(ev.color)), ...dayCards.map(() => "bg-neutral-400")]} />
                                ) : (
                                    <div className="flex flex-col gap-0.5">
                                        {dayEvents.slice(0, 3).map((ev) => (
                                            <EventChip
                                                key={`${ev.id}:${ev.startAt}`}
                                                ev={ev}
                                                draggable={canDragEvent(ev)}
                                                showPageIcon={!pageId}
                                                onOpen={() => { if (!justDragged.current) openEditEvent(ev); }}
                                            />
                                        ))}
                                        {visibleCards.map((card) => (
                                            <CardChip key={card.id} card={card} draggable={canEdit} wasDragged={() => justDragged.current} />
                                        ))}
                                        {hidden > 0 && (
                                            <span className="px-1 text-[10px] text-neutral-400">+{hidden} mais</span>
                                        )}
                                    </div>
                                )}
                            </DayCell>
                        );
                    })}
                </div>
                <DragOverlay dropAnimation={null}>{dragging && <DragPreview id={dragging} events={events} cards={cards} />}</DragOverlay>
                </DndContext>
            </div>

            {isPhone && (
                <section aria-label="Agenda do dia" className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="min-w-0 font-semibold">{dayTitle(dayKey(year, month, shownDay))}</h3>
                        {canEdit && (
                            <button
                                onClick={() => openNewEvent(shownDay)}
                                className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                            >
                                <Plus className="h-4 w-4" />
                                Evento neste dia
                            </button>
                        )}
                    </div>
                    {eventsForDay(shownDay).map((ev) => (
                        <button
                            key={`${ev.id}:${ev.startAt}`}
                            onClick={() => openEditEvent(ev)}
                            className={clsx("flex items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium", colorClassOf(ev.color))}
                        >
                            {ev.repeat && <Repeat className="h-3.5 w-3.5 shrink-0 opacity-70" aria-label="Repete" />}
                            <span className="min-w-0 flex-1">{ev.title}</span>
                            <span className="shrink-0 text-xs opacity-70">{ev.allDay ? "Dia todo" : timeOf(ev.startAt)}</span>
                        </button>
                    ))}
                    {cardsForDay(shownDay).map((card) => (
                        <Link
                            key={card.id}
                            href={`/paginas/${card.page.id}?card=${card.id}`}
                            className={clsx(
                                "flex items-center gap-2 rounded-lg border border-dashed border-neutral-300 px-3 py-2.5 text-sm dark:border-neutral-700",
                                card.done && "text-neutral-400 line-through"
                            )}
                        >
                            {card.done ? <SquareCheck className="h-4 w-4 shrink-0 opacity-70" aria-hidden /> : <Square className="h-4 w-4 shrink-0 opacity-70" aria-hidden />}
                            <span className="min-w-0 flex-1">{card.title}</span>
                            <span className="max-w-[40%] shrink-0 truncate text-xs text-neutral-400 no-underline">{pageLabel(card.page)}</span>
                        </Link>
                    ))}
                    {eventsForDay(shownDay).length === 0 && cardsForDay(shownDay).length === 0 && (
                        <p className="py-3 text-center text-sm text-neutral-400">Nada neste dia.</p>
                    )}
                </section>
            )}

            {/* Event form modal */}
            {showForm && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setShowForm(false)}>
                    <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
                    <div
                        className="relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-700 dark:bg-neutral-900"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex shrink-0 items-center justify-between border-b border-neutral-100 px-5 py-4 dark:border-neutral-800">
                            <h3 className="font-semibold">{activeEvent ? "Editar evento" : "Novo evento"}</h3>
                            <button onClick={() => setShowForm(false)} aria-label="Fechar" className="rounded-lg p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800">
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {/* Mais alto que a tela do celular: o meio rola, o título e os botões ficam. */}
                        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-5">
                            <div>
                                <label className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300">Título *</label>
                                <input
                                    autoFocus
                                    value={form.title}
                                    onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                                    onKeyDown={(e) => e.key === "Enter" && submit()}
                                    placeholder="Nome do evento"
                                    className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                                />
                            </div>

                            {/* Description */}
                            <div>
                                <label className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300">Descrição</label>
                                <textarea
                                    value={form.description}
                                    onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                                    rows={2}
                                    placeholder="Detalhes opcionais…"
                                    className="w-full resize-none rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                                />
                            </div>

                            {}
                            <label className="flex cursor-pointer items-center gap-2">
                                <input
                                    type="checkbox"
                                    checked={form.allDay}
                                    onChange={(e) => setForm((f) => ({ ...f, allDay: e.target.checked }))}
                                    className="h-4 w-4 rounded border-neutral-300 accent-blue-600"
                                />
                                <span className="text-sm text-neutral-700 dark:text-neutral-300">Dia inteiro</span>
                            </label>

                            {/* Dates */}
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-neutral-500">Início *</label>
                                    <input
                                        type={form.allDay ? "date" : "datetime-local"}
                                        value={form.allDay ? form.startAt.slice(0, 10) : form.startAt}
                                        onChange={(e) => setForm((f) => ({ ...f, startAt: form.allDay ? e.target.value + "T00:00" : e.target.value }))}
                                        className="w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-neutral-500">Fim</label>
                                    <input
                                        type={form.allDay ? "date" : "datetime-local"}
                                        value={form.allDay ? (form.endAt?.slice(0, 10) ?? "") : (form.endAt ?? "")}
                                        onChange={(e) => setForm((f) => ({ ...f, endAt: form.allDay ? e.target.value + "T23:59" : e.target.value }))}
                                        className="w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                                    />
                                </div>
                            </div>

                            {/* Repetição */}
                            <div>
                                <label htmlFor="event-repeat" className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300">
                                    Repetir
                                </label>
                                <div className="flex flex-wrap gap-2">
                                    <select
                                        id="event-repeat"
                                        value={form.repeat}
                                        disabled={!canEdit}
                                        onChange={(e) => setForm((f) => ({ ...f, repeat: e.target.value }))}
                                        className="min-w-0 flex-1 rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-500 disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                                    >
                                        {repeatOptions(form.startAt).map((o) => (
                                            <option key={o.value} value={o.value}>{o.label}</option>
                                        ))}
                                    </select>
                                    {form.repeat && (
                                        <label className="flex items-center gap-1.5 text-sm text-neutral-600 dark:text-neutral-400">
                                            até
                                            <input
                                                type="date"
                                                aria-label="Repetir até"
                                                value={form.repeatUntil}
                                                min={form.startAt.slice(0, 10)}
                                                disabled={!canEdit}
                                                onChange={(e) => setForm((f) => ({ ...f, repeatUntil: e.target.value }))}
                                                className="rounded-lg border border-neutral-200 bg-white px-2 py-1 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                                            />
                                        </label>
                                    )}
                                </div>
                                {form.repeat && (
                                    <p className="mt-1 text-xs text-neutral-400">
                                        {form.repeatUntil ? "" : "Sem data final, repete sempre. "}
                                        {activeEvent?.occurrence && "As mudanças valem para todas as repetições."}
                                    </p>
                                )}
                            </div>

                            {/* Lembrete no sino */}
                            <div>
                                <label htmlFor="event-remind" className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300">
                                    Lembrete
                                </label>
                                <select
                                    id="event-remind"
                                    value={form.remind}
                                    disabled={!canEdit}
                                    onChange={(e) => setForm((f) => ({ ...f, remind: e.target.value }))}
                                    className="w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-500 disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                                >
                                    {/* Um valor salvo que não está na lista, vindo de outra versão, continua aparecendo. */}
                                    {!REMIND_OPTIONS.some((o) => o.value === form.remind) && (
                                        <option value={form.remind}>{form.remind} minutos antes</option>
                                    )}
                                    {REMIND_OPTIONS.map((o) => (
                                        <option key={o.value} value={o.value}>{o.label}</option>
                                    ))}
                                </select>
                                {form.remind !== "" && (
                                    <label className="mt-2 flex cursor-pointer items-center gap-2">
                                        <input
                                            type="checkbox"
                                            checked={form.remindEveryone}
                                            disabled={!canEdit}
                                            onChange={(e) => setForm((f) => ({ ...f, remindEveryone: e.target.checked }))}
                                            className="h-4 w-4 rounded border-neutral-300 accent-blue-600"
                                        />
                                        <span className="text-sm text-neutral-700 dark:text-neutral-300">Avisar todos os membros do workspace</span>
                                    </label>
                                )}
                                <p className="mt-1 text-xs text-neutral-400">
                                    {form.remind === ""
                                        ? "Ninguém é avisado no sino."
                                        : form.remindEveryone
                                            ? "Todos os membros recebem o aviso no sino."
                                            : "Só quem criou o evento recebe o aviso no sino."}
                                </p>
                            </div>

                            {/* Página ligada */}
                            <div>
                                <label htmlFor="event-page" className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300">
                                    Página
                                </label>
                                <select
                                    id="event-page"
                                    value={form.pageId}
                                    disabled={!canEdit}
                                    onChange={(e) => setForm((f) => ({ ...f, pageId: e.target.value }))}
                                    className="w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-500 disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                                >
                                    <option value="">Nenhuma</option>
                                    {/* A página atual aparece mesmo antes de a lista chegar, ou se estiver arquivada. */}
                                    {activeEvent?.page && !pages?.some((p) => p.id === activeEvent.page!.id) && (
                                        <option value={activeEvent.page.id}>{pageLabel(activeEvent.page)}</option>
                                    )}
                                    {pages?.map((p) => (
                                        <option key={p.id} value={p.id}>{pageLabel(p)}</option>
                                    ))}
                                </select>
                                {activeEvent?.page && activeEvent.page.id === form.pageId && activeEvent.page.id !== pageId && (
                                    <Link
                                        href={`/paginas/${activeEvent.page.id}`}
                                        className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                                    >
                                        Abrir {pageLabel(activeEvent.page)}
                                        <ArrowUpRight className="h-3 w-3" />
                                    </Link>
                                )}
                            </div>

                            <div>
                                <label className="mb-2 block text-sm font-medium text-neutral-700 dark:text-neutral-300">Cor</label>
                                <div className="flex gap-2">
                                    {COLORS.map((c) => (
                                        <button
                                            key={c.value}
                                            onClick={() => setForm((f) => ({ ...f, color: c.value }))}
                                            title={c.label}
                                            className={clsx(
                                                "h-6 w-6 rounded-full transition-transform hover:scale-110",
                                                c.bg,
                                                form.color === c.value && "ring-2 ring-offset-2 ring-offset-white ring-neutral-400 dark:ring-offset-neutral-900"
                                            )}
                                        />
                                    ))}
                                </div>
                            </div>
                        </div>

                        {error && <p role="alert" className="px-5 pb-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
                        <div className="flex items-center justify-between border-t border-neutral-100 px-5 py-4 dark:border-neutral-800">
                            {activeEvent && (activeEvent.createdBy?.id === currentUserId || canModerate) && (
                                activeEvent.occurrence ? (
                                    <div className="flex flex-col items-start">
                                        <button
                                            onClick={() => skipOccurrence(activeEvent)}
                                            className="flex items-center gap-1.5 rounded-lg px-3 py-1 text-sm text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                            Excluir este dia
                                        </button>
                                        <button
                                            onClick={() => deleteEvent(activeEvent.id)}
                                            className="rounded-lg px-3 py-1 text-xs text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                                        >
                                            Excluir todas as repetições
                                        </button>
                                    </div>
                                ) : (
                                    <button
                                        onClick={() => deleteEvent(activeEvent.id)}
                                        className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        Excluir
                                    </button>
                                )
                            )}
                            <div className="ml-auto flex gap-2">
                                <button
                                    onClick={() => setShowForm(false)}
                                    className="rounded-lg px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
                                >
                                    Cancelar
                                </button>
                                <button
                                    onClick={submit}
                                    disabled={!form.title.trim() || !form.startAt || submitting}
                                    className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                                >
                                    {submitting ? "Salvando…" : activeEvent ? "Salvar" : "Criar"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

const colorDotOf = (color: string) => COLORS.find((c) => c.value === color)?.bg ?? "bg-blue-500";
const colorClassOf = (color: string) => COLORS.find((c) => c.value === color)?.light ?? "bg-blue-100 text-blue-800";
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

function EventChip({ ev, draggable, showPageIcon, onOpen }: { ev: CalendarEvent; draggable: boolean; showPageIcon: boolean; onOpen: () => void }) {
    const { ref, dragProps, isDragging } = useChipDrag(`event:${ev.id}`, !draggable);
    return (
        <button
            ref={ref}
            {...dragProps}
            onClick={(e) => { e.stopPropagation(); onOpen(); }}
            className={clsx(EVENT_CHIP, colorClassOf(ev.color), draggable && "touch-none", isDragging && "opacity-40")}
        >
            {ev.page && showPageIcon && (
                <FileText className="mr-0.5 inline h-3 w-3 -translate-y-px opacity-70" aria-label="Ligado a uma página" />
            )}
            {ev.repeat && <Repeat className="mr-0.5 inline h-3 w-3 -translate-y-px opacity-70" aria-label="Repete" />}
            {!ev.allDay && <span className="mr-1 hidden opacity-70 sm:inline">{timeOf(ev.startAt)}</span>}
            {ev.title}
        </button>
    );
}

function CardChip({ card, draggable, wasDragged }: { card: CalendarCard; draggable: boolean; wasDragged: () => boolean }) {
    const { ref, dragProps, isDragging } = useChipDrag(`card:${card.id}`, !draggable);
    const Icon = card.done ? SquareCheck : Square;
    return (
        <Link
            ref={ref}
            {...dragProps}
            href={`/paginas/${card.page.id}?card=${card.id}`}
            draggable={false}
            onClick={(e) => { e.stopPropagation(); if (wasDragged()) e.preventDefault(); }}
            title={`${card.title} · ${pageLabel(card.page)}`}
            className={clsx(
                CARD_CHIP,
                card.done && "text-neutral-400 line-through dark:text-neutral-500",
                draggable && "touch-none",
                isDragging && "opacity-40"
            )}
        >
            <Icon className="mr-0.5 inline h-3 w-3 -translate-y-px opacity-70" aria-hidden />
            {card.title}
        </Link>
    );
}

/** O que acompanha o ponteiro durante o arraste. */
function DragPreview({ id, events, cards }: { id: string; events: CalendarEvent[]; cards: CalendarCard[] }) {
    const [kind, itemId] = id.split(":");
    const ev = kind === "event" ? events.find((e) => e.id === itemId) : undefined;
    const card = kind === "card" ? cards.find((c) => c.id === itemId) : undefined;
    if (ev) return <div className={clsx(EVENT_CHIP, colorClassOf(ev.color), "w-32 cursor-grabbing shadow-lg")}>{ev.title}</div>;
    if (card) return <div className={clsx(CARD_CHIP, "w-32 cursor-grabbing shadow-lg")}>{card.title}</div>;
    return null;
}
