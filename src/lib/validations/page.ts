import { z } from "zod";

export const createPageSchema = z.object({
    workspaceId: z.string().min(1, "workspaceId é obrigatório"),
    parentId: z.string().nullish(),
    title: z.string().max(500, "Título muito longo").optional(),
    icon: z.string().max(50).nullish(),
});

export const updatePageSchema = z.object({
    title: z.string().max(500, "Título muito longo").optional(),
    icon: z.string().max(50).nullish(),
    favorite: z.boolean().optional(),
    archived: z.boolean().optional(),
    deleted: z.boolean().optional(),
});

export const saveContentSchema = z.object({
    content: z.record(z.string(), z.unknown()),
    /** Versão que o editor carregou; null se a página ainda não tinha texto. */
    version: z.string().nullable(),
    editorId: z.string().min(1).max(64),
    /** Em caso de conflito, guarda o texto em uma página nova em vez de recusar. */
    copyOnConflict: z.boolean().default(false),
});
