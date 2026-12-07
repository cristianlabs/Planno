import { z } from "zod";

export const EVENT_COLORS = ["blue", "green", "red", "yellow", "purple", "pink", "orange"] as const;

const date = z.coerce.date({ error: "Data inválida" });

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
