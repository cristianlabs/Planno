import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Códigos do aplicativo autenticador (TOTP, RFC 6238): 6 números que mudam a cada 30 segundos.
const STEP_SECONDS = 30;
const DIGITS = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function toBase32(bytes: Buffer) {
    let bits = "";
    for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
    return (bits.match(/.{1,5}/g) ?? []).map((group) => ALPHABET[parseInt(group.padEnd(5, "0"), 2)]).join("");
}

function fromBase32(text: string) {
    const bits = [...text].map((char) => ALPHABET.indexOf(char).toString(2).padStart(5, "0")).join("");
    return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
}

export const newSecret = () => toBase32(randomBytes(20));

export const stepAt = (now: Date) => Math.floor(now.getTime() / 1000 / STEP_SECONDS);

/** Código de um intervalo de 30 segundos. */
export function codeAt(secret: string, step: number) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const hash = createHmac("sha1", fromBase32(secret)).update(counter).digest();
    const offset = hash[hash.length - 1] & 0xf;
    return String((hash.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS).padStart(DIGITS, "0");
}

/**
 * Intervalo a que o código pertence, ou null se não serve. Aceita também o anterior e o seguinte,
 * para relógios um pouco fora da hora e para quem digita na virada.
 */
export function matchingStep(secret: string, code: string, now: Date) {
    if (!/^\d{6}$/.test(code)) return null;
    const current = stepAt(now);
    return [current, current - 1, current + 1].find((step) => timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code))) ?? null;
}

/** Endereço que o QR code leva para o aplicativo. */
export const totpUri = (secret: string, email: string) =>
    `otpauth://totp/${encodeURIComponent("Litto Planno")}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent("Litto Planno")}`;
