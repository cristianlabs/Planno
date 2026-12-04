import { createHash, randomBytes } from "node:crypto";

/** Código para links enviados por e-mail. No banco fica só o hash dele. */
export const newToken = () => randomBytes(32).toString("base64url");

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
