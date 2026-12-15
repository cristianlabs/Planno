/**
 * Repetição de eventos do calendário. As datas são contadas no horário de Brasília: um evento das 10h
 * toda segunda continua às 10h, e "todo mês no dia 31" pula os meses que não têm dia 31.
 */

export const REPEATS = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;
export type Repeat = (typeof REPEATS)[number];

const TIME_ZONE = "America/Sao_Paulo";
const DAY_MS = 86_400_000;
/** Um evento diário com repetição sem fim não pode gerar uma lista sem fim. */
const MAX_OCCURRENCES = 500;

export interface RepeatingEvent {
    startAt: Date;
    endAt: Date | null;
    repeat: string | null;
    repeatUntil: Date | null;
    skipDates?: Date[];
}

export interface Occurrence {
    startAt: Date;
    endAt: Date | null;
}

const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** Quanto o relógio de Brasília está à frente do UTC nesse instante (negativo: atrás). */
function offsetMs(date: Date) {
    const p = Object.fromEntries(formatter.formatToParts(date).map((x) => [x.type, x.value]));
    const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    return local - Math.floor(date.getTime() / 1000) * 1000;
}

/** O instante em que o relógio de Brasília marca esses campos (dados como se fossem UTC). */
function fromLocal(localMs: number) {
    const guess = localMs - offsetMs(new Date(localMs));
    return new Date(localMs - offsetMs(new Date(guess)));
}

/** Data e hora de Brasília da k-ésima repetição, ou null se esse dia não existe (31 de abril). */
function nth(local: Date, repeat: Repeat, k: number): number | null {
    const y = local.getUTCFullYear(), m = local.getUTCMonth(), d = local.getUTCDate();
    const time = local.getTime() % DAY_MS;
    let year = y, month = m, day = d;
    if (repeat === "DAILY") day += k;
    else if (repeat === "WEEKLY") day += 7 * k;
    else if (repeat === "MONTHLY") month += k;
    else year += k;
    const ms = Date.UTC(year, month, day) + time;
    // Mês ou ano somado: se o dia "virou" (31 de abril vira 1º de maio), esse mês não tem a data.
    if ((repeat === "MONTHLY" || repeat === "YEARLY") && new Date(ms).getUTCDate() !== d) return null;
    return ms;
}

/** Quantas repetições cabem antes de `from`, por baixo, para não percorrer anos de um evento diário. */
function firstIndex(start: Date, from: Date, repeat: Repeat) {
    const gap = from.getTime() - start.getTime();
    if (gap <= 0) return 0;
    const period = { DAILY: DAY_MS, WEEKLY: 7 * DAY_MS, MONTHLY: 31 * DAY_MS, YEARLY: 366 * DAY_MS }[repeat];
    return Math.max(0, Math.floor(gap / period) - 1);
}

export const isRepeat = (value: string | null | undefined): value is Repeat => REPEATS.includes(value as Repeat);

/**
 * As vezes em que o evento acontece com início entre `from` e `to`, inclusive. Evento que não
 * repete aparece uma vez, se começar no período. Dias excluídos um a um ficam de fora.
 */
export function occurrences(event: RepeatingEvent, from: Date, to: Date): Occurrence[] {
    const duration = event.endAt ? event.endAt.getTime() - event.startAt.getTime() : null;
    const at = (startMs: number): Occurrence => ({
        startAt: new Date(startMs),
        endAt: duration === null ? null : new Date(startMs + duration),
    });

    if (!isRepeat(event.repeat)) {
        const s = event.startAt.getTime();
        return s >= from.getTime() && s <= to.getTime() ? [at(s)] : [];
    }

    const skipped = new Set((event.skipDates ?? []).map((d) => d.getTime()));
    const last = Math.min(to.getTime(), event.repeatUntil?.getTime() ?? Infinity);
    const local = new Date(event.startAt.getTime() + offsetMs(event.startAt));
    const result: Occurrence[] = [];

    const first = firstIndex(event.startAt, from, event.repeat);
    for (let k = first; result.length < MAX_OCCURRENCES && k < first + 10 * MAX_OCCURRENCES; k++) {
        const localMs = nth(local, event.repeat, k);
        if (localMs === null) continue;
        const start = fromLocal(localMs).getTime();
        if (start > last) break;
        if (start >= from.getTime() && !skipped.has(start)) result.push(at(start));
    }
    return result;
}

/** Se `startAt` é mesmo uma das repetições do evento (para excluir só aquele dia). */
export function isOccurrence(event: RepeatingEvent, startAt: Date) {
    return occurrences({ ...event, skipDates: [] }, startAt, startAt).length === 1;
}
