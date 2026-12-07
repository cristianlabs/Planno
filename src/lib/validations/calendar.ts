import { z } from "zod";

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
};

export const createEventSchema = z.object({
    ...eventFields,
    workspaceId: z.string().min(1, "workspaceId obrigatório"),
    pageId: z.string().nullish(),
});

export const updateEventSchema = z.object(eventFields).partial();

/** Período pedido pela tela do calendário. */
export const eventRangeSchema = z.object({ from: date, to: date });
