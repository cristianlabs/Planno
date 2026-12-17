import type { DbProperty } from "@/types/database";
import { isDoneColumn } from "@/lib/cards";

/**
 * Cards que se repetem: ao concluir um, nasce o próximo, com o prazo seguinte. Aqui ficam as contas,
 * usadas pelo servidor e pela tela; a criação do próximo card fica em `repeat-card.ts`.
 */
export const CARD_REPEATS = ["DAILY", "WEEKDAYS", "WEEKLY", "MONTHLY", "YEARLY"] as const;
export type CardRepeat = (typeof CARD_REPEATS)[number];

export const CARD_REPEAT_LABELS: Record<CardRepeat, string> = {
    DAILY: "Todo dia",
    WEEKDAYS: "Todo dia útil",
    WEEKLY: "Toda semana",
    MONTHLY: "Todo mês",
    YEARLY: "Todo ano",
};

export const isCardRepeat = (value: unknown): value is CardRepeat => CARD_REPEATS.includes(value as CardRepeat);

/** Datas como "2026-12-04", contadas em UTC para o fuso não mudar o dia. */
const parse = (date: string) => new Date(`${date}T00:00:00Z`);
const format = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(date: string, days: number) {
    const d = parse(date);
    d.setUTCDate(d.getUTCDate() + days);
    return format(d);
}

const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/**
 * Próximo prazo: o primeiro depois de `due` que ainda não passou. Quem conclui atrasado não recebe um
 * card já vencido. Sem prazo, conta a partir de hoje.
 *
 * "Todo mês no dia 31" cai no último dia dos meses mais curtos. `day` é o dia que se quer, devolvido
 * para guardar no card novo: sem ele, depois de 28 de fevereiro a repetição ficaria no dia 28.
 */
export function nextDue(repeat: CardRepeat, due: string | null, today: string, day?: number | null): { due: string; day: number | null } {
    if (repeat === "DAILY" || repeat === "WEEKDAYS") {
        let next = due ?? today;
        if (next < today) next = addDays(today, -1);
        do next = addDays(next, 1);
        while (repeat === "WEEKDAYS" && [0, 6].includes(parse(next).getUTCDay()));
        return { due: next, day: null };
    }

    const base = due ?? today;
    if (repeat === "WEEKLY") {
        let next = addDays(base, 7);
        while (next < today) next = addDays(next, 7);
        return { due: next, day: null };
    }

    const start = parse(base);
    const [year, month, date] = [start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()];
    // O dia guardado só vale se o prazo ainda é o que a repetição encurtou, e não um escolhido depois.
    const wanted = day && day > date && date === lastDay(year, month) ? day : date;
    const step = repeat === "MONTHLY" ? 1 : 12;
    for (let k = step; ; k += step) {
        const first = new Date(Date.UTC(year, month + k, 1));
        const [y, m] = [first.getUTCFullYear(), first.getUTCMonth()];
        const next = format(new Date(Date.UTC(y, m, Math.min(wanted, lastDay(y, m)))));
        if (next >= today) return { due: next, day: wanted };
    }
}

type Property = Pick<DbProperty, "type" | "config">;

/** A repetição depende de uma coluna marcada como concluída. */
export const hasDoneColumn = (properties: Property[]) =>
    !!properties.find((p) => p.type === "SELECT")?.config?.options?.some(isDoneColumn);
