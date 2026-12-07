import { z } from "zod";

// OWNER fica de fora de propósito: ninguém pode ser promovido a proprietário por aqui.
export const assignableRoleSchema = z.enum(["ADMIN", "MEMBER", "GUEST"]);

const workspaceName = z.string().trim().min(1, "Nome obrigatório").max(100, "Nome muito longo");
const workspaceIcon = z.string().max(50).nullish();

export const createWorkspaceSchema = z.object({ name: workspaceName, icon: workspaceIcon });
export const updateWorkspaceSchema = z.object({ name: workspaceName.optional(), icon: workspaceIcon });

export const inviteSchema = z.object({
    email: z.string({ error: "E-mail inválido" }).trim().toLowerCase().email("E-mail inválido"),
    role: assignableRoleSchema.default("MEMBER"),
});
export const changeRoleSchema = z.object({ role: assignableRoleSchema });
