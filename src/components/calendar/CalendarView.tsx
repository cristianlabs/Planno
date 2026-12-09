"use client";

import { useState, useEffect } from "react";
import { ChevronLeft, ChevronRight, Plus, X, Trash2 } from "lucide-react";
import { clsx } from "clsx";

interface CalendarEvent {
    id: string;
    title: string;
    description?: string | null;
    startAt: string;
    endAt?: string | null;
    allDay: boolean;
    color: string;
    createdBy: { id: string; name: string };
}

const COLORS = [
    { value: "blue", label: "Azul", bg: "bg-blue-500", light: "bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200" },
    { value: "green", label: "Verde", bg: "bg-green-500", light: "bg-green-100 text-green-800 dark:bg-green-900/60 dark:text-green-200" },
    { value: "red", label: "Vermelho", bg: "bg-red-500", light: "bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-200" },
    { value: "yellow", label: "Amarelo", bg: "bg-yellow-400", light: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/60 dark:text-yellow-200" },
    { value: "purple", label: "Roxo", bg: "bg-purple-500", light: "bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-200" },
    { value: "pink", label: "Rosa", bg: "bg-pink-500", light: "bg-pink-100 text-pink-800 dark:bg-pink-900/60 dark:text-pink-200" },
    { value: "orange", label: "Laranja", bg: "bg-orange-500", light: "bg-orange-100 text-orange-800 dark:bg-orange-900/60 dark:text-orange-200" },
];

const DAY_NAMES = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MONTH_NAMES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

interface CalendarViewProps {
    workspaceId: string;
    pageId?: string;
    currentUserId: string;
    canEdit: boolean;
}

interface EventForm {
    title: string;
    description: string;
    startAt: string;
    endAt: string;
    allDay: boolean;
    color: string;
}

const EMPTY_FORM: EventForm = {
    title: "",
    description: "",
    startAt: "",
    endAt: "",
    allDay: false,
    color: "blue",
};

export function CalendarView({ workspaceId, pageId, currentUserId, canEdit }: CalendarViewProps) {
    const [year, setYear] = useState(() => new Date().getFullYear());
    const [month, setMonth] = useState(() => new Date().getMonth());
    const [events, setEvents] = useState<CalendarEvent[]>([]);
    const [showForm, setShowForm] = useState(false);
    const [form, setForm] = useState<EventForm>(EMPTY_FORM);
    const [activeEvent, setActiveEvent] = useState<CalendarEvent | null>(null);
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        // Trocando de mês rápido, a resposta de um mês antigo pode chegar depois: ela é descartada.
        let stale = false;
        const from = new Date(year, month, 1).toISOString();
        const to = new Date(year, month + 1, 0, 23, 59, 59).toISOString();
        const qs = new URLSearchParams({ workspaceId, from, to, ...(pageId ? { pageId } : {}) });
        fetch(`/api/calendar/events?${qs}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data: CalendarEvent[] | null) => { if (data && !stale) setEvents(data); })
            .catch(() => {});
        return () => { stale = true; };
    }, [workspaceId, pageId, year, month]);

    function prevMonth() {
        if (month === 0) { setMonth(11); setYear((y) => y - 1); }
        else setMonth((m) => m - 1);
    }
    function nextMonth() {
        if (month === 11) { setMonth(0); setYear((y) => y + 1); }
        else setMonth((m) => m + 1);
    }

    function openNewEvent(day: number) {
        if (!canEdit) return;
        const pad = (n: number) => String(n).padStart(2, "0");
        const dateStr = `${year}-${pad(month + 1)}-${pad(day)}`;
        setForm({ ...EMPTY_FORM, startAt: `${dateStr}T09:00`, endAt: `${dateStr}T10:00` });
        setActiveEvent(null);
        setShowForm(true);
    }

    function openEditEvent(e: CalendarEvent) {
        const toLocal = (iso: string) => {
            const d = new Date(iso);
            const pad = (n: number) => String(n).padStart(2, "0");
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        };
        setForm({
            title: e.title,
            description: e.description ?? "",
            startAt: toLocal(e.startAt),
            endAt: e.endAt ? toLocal(e.endAt) : "",
            allDay: e.allDay,
            color: e.color,
        });
        setActiveEvent(e);
        setShowForm(true);
    }

    async function submit() {
        if (!form.title.trim() || !form.startAt) return;
        setSubmitting(true);
        // O formulário tem a hora local, sem fuso. Convertida aqui, ela vale igual em qualquer servidor.
        const dates = {
            startAt: new Date(form.startAt).toISOString(),
            endAt: form.endAt ? new Date(form.endAt).toISOString() : null,
        };
        try {
            if (activeEvent) {
                const res = await fetch(`/api/calendar/events/${activeEvent.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ...form, ...dates }),
                });
                if (res.ok) { const ev = await res.json(); setEvents((prev) => prev.map((e) => (e.id === ev.id ? ev : e))); }
            } else {
                const res = await fetch("/api/calendar/events", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ workspaceId, pageId: pageId || null, ...form, ...dates }),
                });
                if (res.ok) { const ev = await res.json(); setEvents((prev) => [...prev, ev]); }
            }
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
    }

    // Build calendar grid
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: (number | null)[] = [
        ...Array(firstDay).fill(null),
        ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
    ];
    while (cells.length % 7 !== 0) cells.push(null);

    const today = new Date();

    function eventsForDay(day: number) {
        return events.filter((e) => {
            const d = new Date(e.startAt);
            return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day;
        });
    }

    function colorClass(color: string) {
        return COLORS.find((c) => c.value === color)?.light ?? "bg-blue-100 text-blue-800";
    }

    function formatTime(iso: string) {
        const d = new Date(iso);
        return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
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
                        onClick={() => { setYear(today.getFullYear()); setMonth(today.getMonth()); }}
                        className="rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    >
                        Hoje
                    </button>
                </div>
                {canEdit && (
                    <button
                        onClick={() => { setActiveEvent(null); setForm(EMPTY_FORM); setShowForm(true); }}
                        className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
                    >
                        <Plus className="h-4 w-4" />
                        Novo evento
                    </button>
                )}
            </div>

            {}
            <div className="overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
                {}
                <div className="grid grid-cols-7 border-b border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900">
                    {DAY_NAMES.map((d) => (
                        <div key={d} className="py-2 text-center text-xs font-semibold uppercase tracking-wide text-neutral-500">
                            {d}
                        </div>
                    ))}
                </div>

                {/* Weeks */}
                <div className="grid grid-cols-7 divide-x divide-y divide-neutral-100 dark:divide-neutral-800">
                    {cells.map((day, i) => {
                        const isToday = day !== null && today.getFullYear() === year && today.getMonth() === month && today.getDate() === day;
                        const dayEvents = day ? eventsForDay(day) : [];
                        return (
                            <div
                                key={i}
                                onClick={() => day && openNewEvent(day)}
                                className={clsx(
                                    "min-h-[90px] min-w-0 cursor-pointer p-0.5 sm:p-1.5 transition-colors",
                                    day ? "hover:bg-neutral-50 dark:hover:bg-neutral-900/50" : "bg-neutral-50/50 dark:bg-neutral-900/20",
                                    !day && "cursor-default"
                                )}
                            >
                                {day && (
                                    <>
                                        <div
                                            className={clsx(
                                                "mb-1 flex h-6 w-6 items-center justify-center rounded-full text-sm font-medium",
                                                isToday ? "bg-blue-600 text-white" : "text-neutral-700 dark:text-neutral-300"
                                            )}
                                        >
                                            {day}
                                        </div>
                                        <div className="flex flex-col gap-0.5">
                                            {dayEvents.slice(0, 3).map((ev) => (
                                                <button
                                                    key={ev.id}
                                                    onClick={(e) => { e.stopPropagation(); openEditEvent(ev); }}
                                                    className={clsx(
                                                        "truncate rounded px-1 py-0.5 sm:px-1.5 text-left text-[11px] font-medium leading-tight",
                                                        colorClass(ev.color)
                                                    )}
                                                >
                                                    {!ev.allDay && <span className="mr-1 hidden opacity-70 sm:inline">{formatTime(ev.startAt)}</span>}
                                                    {ev.title}
                                                </button>
                                            ))}
                                            {dayEvents.length > 3 && (
                                                <span className="px-1 text-[10px] text-neutral-400">+{dayEvents.length - 3} mais</span>
                                            )}
                                        </div>
                                    </>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Event form modal */}
            {showForm && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setShowForm(false)}>
                    <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
                    <div
                        className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-700 dark:bg-neutral-900"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-4 dark:border-neutral-800">
                            <h3 className="font-semibold">{activeEvent ? "Editar evento" : "Novo evento"}</h3>
                            <button onClick={() => setShowForm(false)} className="rounded-lg p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800">
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="flex flex-col gap-4 p-5">
                            {}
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

                            {}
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

                        <div className="flex items-center justify-between border-t border-neutral-100 px-5 py-4 dark:border-neutral-800">
                            {activeEvent && (activeEvent.createdBy.id === currentUserId) && (
                                <button
                                    onClick={() => deleteEvent(activeEvent.id)}
                                    className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Excluir
                                </button>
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
