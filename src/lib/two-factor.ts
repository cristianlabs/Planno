import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { allowCode, clearCodes } from "@/lib/login-attempts";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/token";
import { matchingStep, newSecret, toBase32 } from "@/lib/totp";

export const RECOVERY_CODES = 8;

function key() {
    const secret = process.env.AUTH_SECRET;
    if (!secret) throw new Error("AUTH_SECRET não configurado");
    return Buffer.from(hkdfSync("sha256", secret, "", "planno:duas-etapas", 32));
}

/** Cifra o segredo: uma cópia do banco, como um backup, não basta para gerar códigos. Só serve para esta conta. */
function encrypt(secret: string, userId: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key(), iv).setAAD(Buffer.from(userId));
    const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

/** null se o AUTH_SECRET mudou desde que foi cifrado: aí só os códigos de recuperação funcionam. */
function decrypt(stored: string, userId: string) {
    try {
        const raw = Buffer.from(stored, "base64");
        const decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12), { authTagLength: 16 })
            .setAAD(Buffer.from(userId))
            .setAuthTag(raw.subarray(12, 28));
        return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    } catch (e) {
        console.error("Não foi possível ler o segredo do login em duas etapas. O AUTH_SECRET mudou?", e);
        return null;
    }
}

/** 16 letras e números sorteados (80 bits), em grupos de 4. No banco fica só o hash. */
const newRecoveryCode = () => toBase32(randomBytes(10)).toLowerCase().match(/.{4}/g)!.join("-");
const hashRecovery = (code: string) => hashToken(code.toLowerCase().replace(/[^a-z2-7]/g, ""));

/** Prepara a ativação com um segredo novo. Nada muda no login até a pessoa confirmar um código. null: já está ligado. */
export async function startTwoFactor(userId: string) {
    const secret = newSecret();
    const encrypted = encrypt(secret, userId);
    await prisma.twoFactor.createMany({ data: [{ userId, secret: encrypted }], skipDuplicates: true });
    const { count } = await prisma.twoFactor.updateMany({
        where: { userId, confirmedAt: null }, data: { secret: encrypted, lastStep: 0 },
    });
    return count > 0 ? secret : null;
}

/** Confere um código do aplicativo. Cada um vale uma vez, mesmo em pedidos simultâneos. */
async function spendAppCode(userId: string, code: string, confirmed: boolean, now: Date) {
    const state = { userId, confirmedAt: confirmed ? { not: null } : null };
    const row = await prisma.twoFactor.findFirst({ where: state });
    const secret = row && decrypt(row.secret, userId);
    const step = secret ? matchingStep(secret, code.replace(/\s/g, ""), now) : null;
    if (!row || step === null) return false;
    const { count } = await prisma.twoFactor.updateMany({
        where: { ...state, secret: row.secret, lastStep: { lt: step } },
        data: { lastStep: step, ...(!confirmed && { confirmedAt: now }) },
    });
    return count > 0;
}

/** Confere um código do login em duas etapas já ligado: do aplicativo ou de recuperação, que some ao ser usado. */
export async function checkCode(userId: string, code: string, now = new Date()): Promise<"ok" | "wrong" | "blocked"> {
    if (!(await allowCode(userId))) return "blocked";
    let valid = await spendAppCode(userId, code, true, now);
    if (!valid) {
        const hash = hashRecovery(code);
        valid = (await prisma.$executeRaw`
            UPDATE two_factors SET recovery_codes = array_remove(recovery_codes, ${hash})
            WHERE user_id = ${userId} AND confirmed_at IS NOT NULL AND ${hash} = ANY(recovery_codes)`) > 0;
    }
    if (!valid) return "wrong";
    await clearCodes(userId);
    return "ok";
}

/** Troca os códigos de recuperação. Os novos só aparecem agora: depois, nem o servidor sabe quais são. */
export async function renewRecoveryCodes(userId: string) {
    const codes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
    await prisma.twoFactor.update({ where: { userId }, data: { recoveryCodes: codes.map(hashRecovery) } });
    return codes;
}

/** Liga o login em duas etapas com o primeiro código do aplicativo. Devolve os códigos de recuperação. */
export async function confirmTwoFactor(userId: string, code: string, now = new Date()) {
    if (!(await allowCode(userId))) return "blocked";
    if (!(await spendAppCode(userId, code, false, now))) return "wrong";
    await clearCodes(userId);
    return renewRecoveryCodes(userId);
}
