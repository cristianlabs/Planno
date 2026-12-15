import { z } from "zod";
import { REPEATS } from "@/lib/recurrence";

export const EVENT_COLORS = ["blue", "green", "red", "yellow", "purple", "pink", "orange"] as const;

/**
 * Data com fuso, como "2026-12-10T13:00:00.000Z". Sem o fuso, o servidor usaria o próprio relógio:
 * na Vercel, que roda em UTC, um evento das 10h ficaria às 7h.
 */
const date = z.iso.datetime({ offset: true, error: "Data inválida" }).transform((s) => new Date(s));

const eventFields = {
    title: z.string().trim().min(1, "Título obrigatório").max(200, "Título muito longo"),
    description: z.string().max(5000, "Descrição muito longa").nullish(),
    startAt: date,
    endAt: date.nullish(),
    allDay: z.boolean().optional(),
    color: z.enum(EVENT_COLORS).optional(),
    /** Minutos antes do início para avisar no sino; null desliga. Até uma semana. */
    remindMinutes: z.number().int().min(0).max(7 * 24 * 60).nullish(),
    remindEveryone: z.boolean().optional(),
    /** Repetição; null: não repete. */
    repeat: z.enum(REPEATS).nullish(),
    /** Até quando repete; null: sem fim. */
    repeatUntil: date.nullish(),
};

/** Página do mesmo workspace à qual o evento fica ligado. null desliga. */
const pageId = z.string().min(1).nullish();

export const createEventSchema = z.object({
    ...eventFields,
    workspaceId: z.string().min(1, "workspaceId obrigatório"),
    pageId,
});

export const updateEventSchema = z
    .object({
        ...eventFields,
        pageId,
        /** Exclui só a repetição que começa nesse instante, e mantém as outras. */
        skipOccurrence: date,
    })
    .partial();

export const REPEAT_ENDS_BEFORE_START = "A repetição termina antes do início do evento";

/** Período pedido pela tela do calendário. */
export const eventRangeSchema = z.object({ from: date, to: date });
