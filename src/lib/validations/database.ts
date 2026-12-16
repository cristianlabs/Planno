import { PropertyType } from "@prisma/client";
import { z } from "zod";

const propertyName = z.string().trim().min(1, "Nome obrigatório").max(100, "Nome muito longo");
const propertyType = z.enum(PropertyType, { error: "Tipo de campo inválido" });

const optionSchema = z.object({
    id: z.string().min(1).max(64),
    name: z.string().trim().min(1, "Opção sem nome").max(100, "Nome de opção muito longo"),
    color: z.string().max(20),
    done: z.boolean().optional(),
});

/**
 * Uma mudança nas opções de um campo de seleção (as colunas do quadro). O servidor aplica sobre a
 * lista atual do banco, então duas pessoas editando ao mesmo tempo não apagam a mudança uma da outra.
 */
export const optionChangeSchema = z.discriminatedUnion("action", [
    z.object({ action: z.literal("add"), option: optionSchema }),
    z.object({
        action: z.literal("update"),
        id: z.string().min(1),
        name: optionSchema.shape.name.optional(),
        color: optionSchema.shape.color.optional(),
        done: z.boolean().optional(),
        /** Quantas posições a opção anda: -1 para a esquerda, 1 para a direita. */
        step: z.number().int().min(-200).max(200).optional(),
    }),
    z.object({ action: z.literal("remove"), id: z.string().min(1) }),
], { error: "Alteração de opção inválida" });

export type OptionChange = z.infer<typeof optionChangeSchema>;

/** Cada tabela tem um só título, criado junto com ela. */
export const createPropertySchema = z.object({
    name: propertyName.default("Propriedade"),
    type: propertyType.refine((t) => t !== "TITLE", "A tabela já tem um campo de título").default("TEXT"),
});

export const updatePropertySchema = z.object({
    name: propertyName.optional(),
    type: propertyType.optional(),
    option: optionChangeSchema.optional(),
});

export const setValueSchema = z.object({
    rowId: z.string().min(1),
    propertyId: z.string().min(1),
    value: z.json(),
});

/** Visão nova de uma tabela. Sem tipo, é o quadro, como antes. */
export const createViewSchema = z.object({ type: z.enum(["KANBAN", "CALENDAR"]).default("KANBAN") });

const filterName = z.string().trim().min(1, "Nome obrigatório").max(60, "Nome muito longo");
const filterCriteria = z.object({
    person: z.string().max(64),
    tag: z.string().max(64),
    due: z.enum(["", "late", "today", "week", "none"], { error: "Prazo inválido" }),
}).refine((c) => c.person || c.tag || c.due, "Escolha ao menos um filtro");

export const createFilterSchema = z.object({ name: filterName, criteria: filterCriteria });

export const updateFilterSchema = z.object({ name: filterName.optional(), criteria: filterCriteria.optional() });

export const createDatabaseSchema = z.object({ template: z.enum(["board"]).optional() });
