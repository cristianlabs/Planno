import { CARD_REPEAT_LABELS, isCardRepeat } from "@/lib/card-repeat";

/** Uma linha do histórico do card, como a API devolve. */
export interface CardActivityItem {
    id: string;
    type: string;
    data: Record<string, unknown>;
    createdAt: string;
    actor: { id: string; name: string } | null;
}

const q = (text: unknown) => `“${String(text ?? "")}”`;

/** O que a pessoa fez, sem o nome dela: "mudou Status de “A fazer” para “Fazendo”". */
export function activityText({ type, data }: Pick<CardActivityItem, "type" | "data">): string {
    const text = String(data.text ?? "");
    switch (type) {
        case "CREATED":
            if (data.repeatOf !== undefined) return "concluiu o card anterior, e a repetição criou este";
            if (data.copyOf === undefined) return "criou o card";
            // A cópia de um card sem título não tem o que citar.
            return data.copyOf ? `criou o card como cópia de ${q(data.copyOf)}` : "criou o card como cópia de outro";
        case "VALUE":
            return valueText(data);
        case "CHECKLIST_ADDED":
            return `adicionou ${q(text)} à checklist`;
        case "CHECKLIST_DONE":
            return `concluiu ${q(text)}`;
        case "CHECKLIST_UNDONE":
            return `reabriu ${q(text)}`;
        case "CHECKLIST_RENAMED":
            return `renomeou o item ${q(data.from)} para ${q(data.to)}`;
        case "CHECKLIST_REMOVED":
            return `tirou ${q(text)} da checklist`;
        case "ATTACHMENT_ADDED":
            return `anexou ${q(data.name)}`;
        case "ATTACHMENT_REMOVED":
            return `removeu o anexo ${q(data.name)}`;
        case "REPEAT":
            return isCardRepeat(data.repeat) ? `definiu a repetição: ${q(CARD_REPEAT_LABELS[data.repeat])}` : "tirou a repetição";
        case "TRASHED":
            return "mandou o card para a lixeira";
        case "RESTORED":
            return "restaurou o card da lixeira";
        default:
            return "alterou o card";
    }
}

function valueText(data: Record<string, unknown>) {
    const property = String(data.property ?? "um campo");
    const from = String(data.from ?? "");
    const to = String(data.to ?? "");
    switch (data.propertyType) {
        case "TITLE":
            if (!from) return `deu o título ${q(to)}`;
            if (!to) return `apagou o título ${q(from)}`;
            return `renomeou de ${q(from)} para ${q(to)}`;
        case "CHECKBOX":
            return `${to ? "marcou" : "desmarcou"} ${property}`;
        case "TEXT":
            // Descrições são longas: o histórico só conta que mudaram.
            return to ? `editou ${property}` : `apagou ${property}`;
    }
    if (!from) return `definiu ${property}: ${q(to)}`;
    if (!to) return `limpou ${property} (era ${q(from)})`;
    return `mudou ${property} de ${q(from)} para ${q(to)}`;
}

/** "agora", "há 5 min", "hoje, 14:32", "ontem, 09:10" ou "03/12, 18:00" (com o ano, se for outro). */
export function activityWhen(iso: string, now = new Date()): string {
    const date = new Date(iso);
    const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
    if (minutes < 1) return "agora";
    if (minutes < 60) return `há ${minutes} min`;

    const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((day(now) - day(date)) / 86_400_000);
    if (days === 0) return `hoje, ${time}`;
    if (days === 1) return `ontem, ${time}`;
    const sameYear = date.getFullYear() === now.getFullYear();
    const dayText = date.toLocaleDateString("pt-BR", sameYear ? { day: "2-digit", month: "2-digit" } : { day: "2-digit", month: "2-digit", year: "numeric" });
    return `${dayText}, ${time}`;
}
