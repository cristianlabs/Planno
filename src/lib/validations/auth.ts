import { z } from "zod";
import { isAppImage } from "@/lib/attachments";

export const emailSchema = z.string().trim().toLowerCase().email("Email inválido");

export const passwordSchema = z
    .string()
    .min(8, "Senha deve ter pelo menos 8 caracteres")
    .regex(/[A-Z]/, "Deve conter ao menos uma letra maiúscula")
    .regex(/[0-9]/, "Deve conter ao menos um número");

export const loginSchema = z.object({
    email: emailSchema,
    password: z.string().min(1, "Senha obrigatória"),
    /** Código do aplicativo ou de recuperação, para quem ligou o login em duas etapas. */
    code: z.string().max(40).optional(),
});

const code = z.string({ error: "Código obrigatório" }).trim().min(1, "Código obrigatório").max(40, "Código inválido");
const currentPassword = z.string({ error: "Senha atual obrigatória" }).min(1, "Senha atual obrigatória").max(200, "Senha atual incorreta");
export const startTwoFactorSchema = z.object({ password: currentPassword });
export const confirmPasswordSchema = z.object({ password: currentPassword });
/** O código só é pedido a quem ligou o login em duas etapas. */
export const deleteAccountSchema = z.object({ password: currentPassword, code: code.optional() });
export const confirmTwoFactorSchema = z.object({ code });
export const changeTwoFactorSchema = z.object({ password: currentPassword, code });

export const cadastroSchema = z.object({
    name: z.string().min(2, "Nome deve ter pelo menos 2 caracteres"),
    email: emailSchema,
    password: passwordSchema,
    /** Código do convite para um workspace, quando a pessoa veio por um. */
    invite: z.string().optional(),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
    token: z.string().min(1),
    password: passwordSchema,
});

export type ForgotPasswordSchema = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordSchema = z.infer<typeof resetPasswordSchema>;
export type LoginSchema = z.infer<typeof loginSchema>;
export type CadastroSchema = z.infer<typeof cadastroSchema>;

export const updateUserSchema = z.object({
    name: z.string().trim().min(1, "Nome inválido").max(100, "Nome muito longo").optional(),
    bio: z.string().max(1000, "Bio muito longa").nullish(),
    avatar: z.string().refine(isAppImage, "O avatar precisa ser uma imagem enviada ao Planno").nullish(),
    avatarColor: z.enum(["blue", "purple", "green", "red", "orange", "pink", "teal", "indigo"], { error: "Cor inválida" }).nullish(),
    weeklyDigest: z.boolean({ error: "Valor inválido" }).optional(),
    currentPassword: z.string().optional(),
    newPassword: z.string().optional(),
});
