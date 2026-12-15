"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Bell, CalendarClock, CalendarDays } from "lucide-react";
import Link from "next/link";
import { clsx } from "clsx";
import { Popover } from "@/components/ui/Popover";
import { localDate } from "@/lib/cards";

interface Notif {
  id: string;
  type: string;
  read: boolean;
  data: {
    pageId?: string;
    rowId?: string | null;
    pageTitle?: string;
    authorName?: string;
    body?: string;
    /** Prazo do card, nos avisos de prazo. */
    due?: string;
    /** Nos lembretes de evento. */
    eventId?: string;
    startAt?: string;
    allDay?: boolean;
  };
  createdAt: string;
}

const POLL_EVERY = 60_000;
const IDLE_AFTER = 5 * 60_000;

/** "vence hoje", "vence amanhã" ou "venceu em 03/12", contado a partir de hoje. */
function dueText(due: string) {
  if (due === localDate()) return "vence hoje";
  if (due === localDate(1)) return "vence amanhã";
  if (due > localDate()) return `vence em ${due.split("-").reverse().slice(0, 2).join("/")}`;
  return `venceu em ${due.split("-").reverse().slice(0, 2).join("/")}`;
}

/** "começa em 30 min", "começa às 10:00", "amanhã às 10:00", "começou às 10:00", "hoje (dia inteiro)". */
function eventText(startAt: string, allDay: boolean) {
  const start = new Date(startAt);
  const day = start.toLocaleDateString("en-CA");
  const time = start.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const today = new Date().toLocaleDateString("en-CA");
  const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA");
  const date = start.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
  if (allDay) return day === today ? "é hoje" : day === tomorrow ? "é amanhã" : `é ${date}`;
  const minutes = Math.round((start.getTime() - Date.now()) / 60_000);
  if (minutes < 0) return `começou às ${time}`;
  if (minutes < 60 && day === today) return minutes <= 1 ? "começa agora" : `começa em ${minutes} min`;
  if (day === today) return `começa às ${time}`;
  if (day === tomorrow) return `amanhã às ${time}`;
  return `${date} às ${time}`;
}

/** O lembrete leva ao evento no Calendário, já no mês certo. */
function eventHref(eventId: string, startAt: string) {
  const d = new Date(startAt);
  // `inicio` escolhe a repetição certa quando o evento se repete no mês.
  return `/calendario?mes=${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}&evento=${eventId}&inicio=${encodeURIComponent(startAt)}`;
}

export function NotificationBell() {
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/notifications");
    if (res.ok) setNotifs(await res.json());
  }, []);

  // Consulta a cada minuto só enquanto alguém usa a aba. Aba escondida ou parada há 5 minutos não
  // consulta, para o banco (Neon) poder hibernar. Ao voltar, atualiza na hora.
  useEffect(() => {
    let lastActivity = Date.now();
    let lastLoad = Date.now();
    const refresh = () => { lastLoad = Date.now(); load(); };
    const idle = () => document.hidden || Date.now() - lastActivity > IDLE_AFTER;

    function onActivity() {
      const wasIdle = Date.now() - lastActivity > IDLE_AFTER;
      lastActivity = Date.now();
      if (wasIdle && Date.now() - lastLoad > POLL_EVERY) refresh();
    }
    function onVisible() {
      if (document.hidden) return;
      lastActivity = Date.now();
      if (Date.now() - lastLoad > POLL_EVERY) refresh();
    }

    refresh();
    const timer = setInterval(() => { if (!idle()) refresh(); }, POLL_EVERY);
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "focus"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, onActivity));
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  async function markAllRead() {
    await fetch("/api/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
    setNotifs((prev) => prev.map((n) => ({ ...n, read: true })));
  }

  async function markRead(id: string) {
    await fetch("/api/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [id] }) });
    setNotifs((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }

  const unread = notifs.filter((n) => !n.read).length;

  function formatDate(iso: string) {
    return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  return (
    <div ref={ref} className="relative">
      <button
        aria-label="Notificações"
        onClick={() => { setOpen((v) => !v); if (!open) load(); }}
        className="relative flex h-8 w-8 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-[9px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <Popover anchorRef={ref} onClose={() => setOpen(false)} className="w-80 max-w-[calc(100vw-0.5rem)]">
          <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3 dark:border-neutral-800">
            <span className="text-sm font-semibold">Notificações</span>
            {unread > 0 && (
              <button onClick={markAllRead} className="text-xs text-blue-600 hover:underline">
                Marcar todas como lidas
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto">
            {notifs.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-neutral-400">Nenhuma notificação</p>
            ) : (
              notifs.map((n) => (
                <div
                  key={n.id}
                  className={clsx(
                    "flex gap-3 border-b border-neutral-50 px-4 py-3 dark:border-neutral-800/50",
                    !n.read && "bg-blue-50 dark:bg-blue-950/30"
                  )}
                >
                  {n.type === "EVENT" ? (
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-purple-100 dark:bg-purple-900">
                      <CalendarDays className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                    </div>
                  ) : n.type === "DUE" && n.data.due ? (
                    <div
                      className={clsx(
                        "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                        n.data.due < localDate() ? "bg-red-100 dark:bg-red-900" : "bg-amber-100 dark:bg-amber-900"
                      )}
                    >
                      <CalendarClock
                        className={clsx(
                          "h-3 w-3",
                          n.data.due < localDate() ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"
                        )}
                      />
                    </div>
                  ) : (
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-900">
                      <Bell className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    {n.type === "EVENT" && n.data.eventId && n.data.startAt ? (
                      <p className="text-xs text-neutral-700 dark:text-neutral-300">
                        <Link
                          href={eventHref(n.data.eventId, n.data.startAt)}
                          onClick={() => { markRead(n.id); setOpen(false); }}
                          className="font-medium text-blue-600 hover:underline"
                        >
                          {n.data.body}
                        </Link>{" "}
                        {eventText(n.data.startAt, n.data.allDay ?? false)}
                        {n.data.pageId && n.data.pageTitle && (
                          <span className="text-neutral-400">
                            {" · "}
                            <Link href={`/paginas/${n.data.pageId}`} onClick={() => { markRead(n.id); setOpen(false); }} className="hover:underline">
                              {n.data.pageTitle}
                            </Link>
                          </span>
                        )}
                      </p>
                    ) : n.type === "DUE" && n.data.due ? (
                      <p className="text-xs text-neutral-700 dark:text-neutral-300">
                        <Link
                          href={`/paginas/${n.data.pageId}?card=${n.data.rowId}`}
                          onClick={() => { markRead(n.id); setOpen(false); }}
                          className="font-medium text-blue-600 hover:underline"
                        >
                          {n.data.body}
                        </Link>{" "}
                        {dueText(n.data.due)}
                        {n.data.pageTitle && <span className="text-neutral-400"> · {n.data.pageTitle}</span>}
                      </p>
                    ) : (
                      <>
                        <p className="text-xs text-neutral-700 dark:text-neutral-300">
                          <span className="font-medium">{n.data.authorName}</span> {n.type === "ASSIGNED" ? "atribuiu um card a você" : "mencionou você"}
                          {n.data.pageTitle && (
                            <> em <Link href={n.data.pageId ? `/paginas/${n.data.pageId}${n.data.rowId ? `?card=${n.data.rowId}` : ""}` : "#"} onClick={() => { markRead(n.id); setOpen(false); }} className="font-medium text-blue-600 hover:underline">{n.data.pageTitle}</Link></>
                          )}
                        </p>
                        {n.data.body && (
                          <p className="mt-0.5 truncate text-xs text-neutral-400">&ldquo;{n.data.body}&rdquo;</p>
                        )}
                      </>
                    )}
                    <p className="mt-1 text-[10px] text-neutral-400">{formatDate(n.createdAt)}</p>
                  </div>
                  {!n.read && (
                    <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600" />
                  )}
                </div>
              ))
            )}
          </div>
        </Popover>
      )}
    </div>
  );
}
