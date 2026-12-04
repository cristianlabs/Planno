import { z } from "zod";

export const createPageSchema = z.object({
    workspaceId: z.string().min(1, "workspaceId é obrigatório"),
    parentId: z.string().nullish(),
    title: z.string().optional(),
    icon: z.string().nullish(),
});

export const updatePageSchema = z.object({
    title: z.string().optional(),
    icon: z.string().nullish(),
    favorite: z.boolean().optional(),
    archived: z.boolean().optional(),
    deleted: z.boolean().optional(),
});
