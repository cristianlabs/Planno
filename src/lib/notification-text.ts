import { localDate } from "@/lib/cards";

/** Textos e endereços dos avisos, iguais no sino e na notificação do celular. */
export interface NotificationData {
    pageId?: string;
    rowId?: string | null;
    pageTitle?: string;
    authorName?: string;
    body?: string;
    /** Prazo do card, nos avisos de prazo. */
    due?: string;
    /** Nos avisos de automação: o que aconteceu com o card ("entrou em “Feito”"). */
    event?: string;
    /** Nos lembretes de evento. */
    eventId?: string;
    startAt?: string;
    allDay?: boolean;
}

/** "vence hoje", "vence amanhã" ou "venceu em 03/12", contado a partir de hoje. */
export function dueText(due: string) {
    if (due === localDate()) return "vence hoje";
    if (due === localDate(1)) return "vence amanhã";
    const date = due.split("-").reverse().slice(0, 2).join("/");
    return due > localDate() ? `vence em ${date}` : `venceu em ${date}`;
}

interface EventTextOptions {
    /** Sem isto, vale o fuso de quem está vendo. O servidor precisa dizer qual. */
    timeZone?: string;
    /** "começa em 30 min" só serve para quem lê na hora, e não numa notificação que pode atrasar. */
    relative?: boolean;
}

/** "começa em 30 min", "começa às 10:00", "amanhã às 10:00", "começou às 10:00", "é hoje". */
export function eventText(startAt: string, allDay: boolean, { timeZone, relative = true }: EventTextOptions = {}, now = new Date()) {
    const start = new Date(startAt);
    const dayOf = (d: Date) => d.toLocaleDateString("en-CA", { timeZone });
    const day = dayOf(start);
    const time = start.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone });
    const today = dayOf(now);
    const tomorrow = dayOf(new Date(now.getTime() + 86_400_000));
    const date = start.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone });
    if (allDay) return day === today ? "é hoje" : day === tomorrow ? "é amanhã" : `é ${date}`;
    const minutes = Math.round((start.getTime() - now.getTime()) / 60_000);
    if (minutes < 0) return `começou às ${time}`;
    if (relative && minutes < 60 && day === today) return minutes <= 1 ? "começa agora" : `começa em ${minutes} min`;
    if (day === today) return `começa às ${time}`;
    if (day === tomorrow) return `amanhã às ${time}`;
    return `${date} às ${time}`;
}

/** O lembrete leva ao evento no Calendário, já no mês certo. */
export function eventHref(eventId: string, startAt: string, timeZone?: string) {
    const month = new Date(startAt).toLocaleDateString("en-CA", { timeZone }).slice(0, 7);
    // `inicio` escolhe a repetição certa quando o evento se repete no mês.
    return `/calendario?mes=${month}&evento=${eventId}&inicio=${encodeURIComponent(startAt)}`;
}

/** Página do aviso, com o card aberto se for o caso. */
export const pageHref = ({ pageId, rowId }: NotificationData) => `/paginas/${pageId}${rowId ? `?card=${rowId}` : ""}`;
