import { z } from "zod";
import { confirmPasswordSchema } from "@/lib/validations/auth";

// OWNER fica de fora de propósito: ninguém pode ser promovido a proprietário por aqui.
export const assignableRoleSchema = z.enum(["ADMIN", "MEMBER", "GUEST"]);

const workspaceName = z.string().trim().min(1, "Nome obrigatório").max(100, "Nome muito longo");
const workspaceIcon = z.string().max(50).nullish();

export const createWorkspaceSchema = z.object({ name: workspaceName, icon: workspaceIcon });
export const updateWorkspaceSchema = z.object({
    name: workspaceName.optional(),
    icon: workspaceIcon,
    /** Dia do resumo semanal por e-mail: 0 = domingo … 6 = sábado; null = não envia. */
    digestDay: z.number({ error: "Dia inválido" }).int("Dia inválido").min(0, "Dia inválido").max(6, "Dia inválido").nullable().optional(),
});

export const inviteSchema = z.object({
    email: z.string({ error: "E-mail inválido" }).trim().toLowerCase().email("E-mail inválido"),
    role: assignableRoleSchema.default("MEMBER"),
});
export const transferWorkspaceSchema = confirmPasswordSchema.extend({ memberId: z.string({ error: "Escolha uma pessoa" }).min(1, "Escolha uma pessoa") });

export const updateMemberSchema = z
    .object({
        role: assignableRoleSchema.optional(),
        /** Recebe o resumo semanal deste workspace. Só o proprietário escolhe. */
        receivesDigest: z.boolean({ error: "Valor inválido" }).optional(),
    })
    .refine((d) => d.role !== undefined || d.receivesDigest !== undefined, "Nada para alterar");
