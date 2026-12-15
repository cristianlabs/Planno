"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import {
    KeyboardCode, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection,
    useDraggable, useDroppable, useSensor, useSensors,
    type CollisionDetection, type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { clsx } from "clsx";

/** Peças comuns ao Calendário do workspace e à visão Calendário de um quadro. */

export const DAY_NAMES = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
export const MONTH_NAMES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

export const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-17" do dia `day` do mês (`month` de 0 a 11). */
export const dayKey = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;

/** Dias do mês na grade de 7 colunas, com null antes do dia 1 e depois do último. */
export function monthCells(year: number, month: number) {
    const cells: (number | null)[] = [
        ...Array(new Date(year, month, 1).getDay()).fill(null),
        ...Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => i + 1),
    ];
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
}

const PHONE = "(max-width: 639px)";

/** Tela de celular: o calendário mostra pontinhos na grade e a lista do dia escolhido embaixo. */
export function useIsPhone() {
    return useSyncExternalStore(
        (onChange) => {
            const query = window.matchMedia(PHONE);
            query.addEventListener("change", onChange);
            return () => query.removeEventListener("change", onChange);
        },
        () => window.matchMedia(PHONE).matches,
        () => false
    );
}

/** Altura de um dia na grade: menor no celular, onde os itens aparecem na lista embaixo. */
export const DAY_HEIGHT = "min-h-[52px] sm:min-h-[90px]";

/**
 * Dia do mês que recebe o que é arrastado. O id é a data, "2026-12-17".
 * Com `selected` (no celular), o dia é um botão que escolhe a lista mostrada embaixo da grade.
 */
export function DayCell({ date, onOpen, selected, children }: { date: string; onOpen?: () => void; selected?: boolean; children: ReactNode }) {
    const { setNodeRef, isOver } = useDroppable({ id: date });
    const pickable = selected !== undefined && onOpen;
    return (
        <div
            ref={setNodeRef}
            onClick={onOpen}
            {...(pickable && {
                role: "button",
                tabIndex: 0,
                "aria-pressed": selected,
                "aria-label": dayTitle(date),
                onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); }
                },
            })}
            className={clsx(
                DAY_HEIGHT, "min-w-0 p-0.5 sm:p-1.5 transition-colors",
                onOpen && "cursor-pointer",
                isOver ? "bg-blue-50 ring-2 ring-inset ring-blue-400 dark:bg-blue-950/40"
                    : selected ? "bg-blue-50/60 ring-2 ring-inset ring-blue-300 dark:bg-blue-950/30 dark:ring-blue-800"
                    : "hover:bg-neutral-50 dark:hover:bg-neutral-900/50"
            )}
        >
            {children}
        </div>
    );
}

/** No celular, cada item do dia vira um pontinho; "+" quando há mais de três. */
export function DayDots({ colors }: { colors: string[] }) {
    if (colors.length === 0) return null;
    return (
        <div className="flex flex-wrap items-center gap-0.5 px-0.5" aria-label={`${colors.length} ${colors.length === 1 ? "item" : "itens"}`}>
            {colors.slice(0, 3).map((c, i) => <span key={i} className={clsx("h-1.5 w-1.5 rounded-full", c)} />)}
            {colors.length > 3 && <span className="text-[9px] leading-none text-neutral-400">+</span>}
        </div>
    );
}

/** "Terça, 22 de dezembro" */
export function dayTitle(date: string) {
    const [y, m, d] = date.split("-").map(Number);
    const text = new Date(y, m - 1, d).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Item que pode ser arrastado. O papel de botão ou link do próprio elemento é mantido. */
export function useChipDrag(id: string, disabled: boolean) {
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, disabled });
    return {
        ref: setNodeRef,
        dragProps: disabled ? {} : { ...attributes, ...listeners, role: undefined, tabIndex: undefined },
        isDragging,
    };
}

/** Com o teclado, cada seta pula um dia (esquerda e direita) ou uma semana (cima e baixo). */
const dayKeyboardCoordinates: KeyboardCoordinateGetter = (event, { currentCoordinates, context }) => {
    const rect = context.over ? context.droppableRects.get(context.over.id) : undefined;
    const width = rect?.width ?? 80;
    const height = rect?.height ?? 90;
    const { x, y } = currentCoordinates;
    switch (event.code) {
        case "ArrowRight": return { x: x + width, y };
        case "ArrowLeft": return { x: x - width, y };
        case "ArrowDown": return { x, y: y + height };
        case "ArrowUp": return { x, y: y - height };
    }
    return undefined;
};

/** O dia sob o ponteiro; com o teclado, o dia que a peça cobre mais. */
export const detectDay: CollisionDetection = (args) => {
    const hits = pointerWithin(args);
    return hits.length > 0 ? hits : rectIntersection(args);
};

/** Mouse, toque (segurando um instante) e teclado: Espaço pega e solta, setas mudam de dia, Esc cancela. */
export function useCalendarSensors() {
    return useSensors(
        useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
        useSensor(KeyboardSensor, {
            coordinateGetter: dayKeyboardCoordinates,
            scrollBehavior: "auto",
            keyboardCodes: { start: [KeyboardCode.Space], cancel: [KeyboardCode.Esc], end: [KeyboardCode.Space] },
        })
    );
}
