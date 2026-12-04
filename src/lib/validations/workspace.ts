import { z } from "zod";

// OWNER fica de fora de propósito: ninguém pode ser promovido a proprietário por aqui.
export const assignableRoleSchema = z.enum(["ADMIN", "MEMBER", "GUEST"]);
