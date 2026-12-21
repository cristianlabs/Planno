import { after } from "next/server";
import { dueText, eventHref, eventText, pageHref, type NotificationData } from "@/lib/notification-text";
import { prisma } from "@/lib/prisma";
import { deliver, type Device } from "@/lib/push-service";

const TIME_ZONE = "America/Sao_Paulo";
/** Mais avisos de prazo que isto de uma vez viram uma notificação só. */
const MAX_DUE = 3;
const MAX_TEXT = 160;
const HOUR = 60 * 60;

/** Aviso do sino, como gravado no banco. */
export interface CreatedNotification {
    id: string;
    userId: string;
    type: string;
    data: unknown;
}

export interface PushMessage {
    title: string;
    body: string;
    /** Endereço aberto ao tocar, sempre deste site. */
    url: string;
    /** Uma notificação com a mesma marca substitui a anterior. */
    tag: string;
}

const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text);

export function pushMessage({ id, type, data }: CreatedNotification, now = new Date()): PushMessage {
    const d = data as NotificationData;
    const page = d.pageTitle || "Sem título";
    const message = (title: string, body: string, url: string) => ({ title: clip(title), body: clip(body), url, tag: id });
    if (type === "EVENT" && d.eventId && d.startAt)
        return message(d.body ?? "Evento", eventText(d.startAt, d.allDay ?? false, { timeZone: TIME_ZONE, relative: false }, now), eventHref(d.eventId, d.startAt, TIME_ZONE));
    if (type === "DUE" && d.due) return message(d.body ?? "Card", `${dueText(d.due)} · ${page}`, pageHref(d));
    if (type === "AUTOMATION") return message(d.body ?? "Card", [d.event, page].filter(Boolean).join(" · "), pageHref(d));
    const what = type === "ASSIGNED" ? "atribuiu um card a você" : "mencionou você";
    return message(`${d.authorName ?? "Alguém"} ${what}`, [d.body, page].filter(Boolean).join(" · "), pageHref(d));
}

/** As notificações de uma pessoa. Muitos prazos no mesmo momento viram uma só, que leva a Minhas tarefas. */
function messagesFor(notifications: CreatedNotification[]) {
    const due = notifications.filter((n) => n.type === "DUE");
    if (due.length <= MAX_DUE) return notifications.map((n) => ({ type: n.type, message: pushMessage(n) }));
    return [
        ...notifications.filter((n) => n.type !== "DUE").map((n) => ({ type: n.type, message: pushMessage(n) })),
        { type: "DUE", message: { title: `${due.length} cards com prazo`, body: "Vencem até amanhã ou já venceram. Veja em Minhas tarefas.", url: "/tarefas", tag: due[0].id } },
    ];
}

/** Envia a um aparelho. Devolve se deu certo; um aparelho que não existe mais é esquecido. */
export async function sendToDevice(device: Device, message: PushMessage, type = "MENTION") {
    try {
        await deliver(device, JSON.stringify(message), {
            // Com o celular desligado, o aviso espera este tempo. Um lembrete velho de evento só atrapalha.
            TTL: { EVENT: HOUR, DUE: 12 * HOUR }[type] ?? 48 * HOUR,
            urgency: type === "DUE" ? "normal" : "high",
        });
        return true;
    } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await prisma.pushSubscription.deleteMany({ where: { endpoint: device.endpoint } });
        // Sem o endereço do aparelho no log: quem o tem pode tentar mandar avisos a ele.
        else console.error(`Notificação não entregue (${status ?? (e as Error).message})`);
        return false;
    }
}

/** Manda avisos recém-criados aos aparelhos de cada pessoa. Nunca lança erro: o sino já tem o aviso. */
export async function sendPush(notifications: CreatedNotification[]) {
    if (notifications.length === 0) return;
    try {
        const devices = await prisma.pushSubscription.findMany({ where: { userId: { in: [...new Set(notifications.map((n) => n.userId))] } } });
        await Promise.all(devices.flatMap((device) =>
            messagesFor(notifications.filter((n) => n.userId === device.userId)).map(({ type, message }) => sendToDevice(device, message, type))
        ));
    } catch (e) {
        console.error("Falha ao enviar notificações:", e);
    }
}

/** Como `sendPush`, depois de responder: ninguém espera os serviços de notificação. */
export function pushLater(notifications: CreatedNotification[]) {
    if (notifications.length > 0) after(() => sendPush(notifications));
}
