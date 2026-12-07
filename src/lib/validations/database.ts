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

export const propertyConfigSchema = z.object({ options: z.array(optionSchema).max(200).optional() }).nullable();

/** Cada tabela tem um só título, criado junto com ela. */
export const createPropertySchema = z.object({
    name: propertyName.default("Propriedade"),
    type: propertyType.refine((t) => t !== "TITLE", "A tabela já tem um campo de título").default("TEXT"),
});

export const updatePropertySchema = z.object({
    name: propertyName.optional(),
    type: propertyType.optional(),
    config: propertyConfigSchema.optional(),
});

export const setValueSchema = z.object({
    rowId: z.string().min(1),
    propertyId: z.string().min(1),
    value: z.json(),
});

export const createDatabaseSchema = z.object({ template: z.enum(["board"]).optional() });
