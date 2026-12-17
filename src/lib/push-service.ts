import { createECDH, hkdfSync } from "node:crypto";
import { sendNotification, type RequestOptions } from "web-push";
import { appUrl } from "@/lib/app-url";

export interface Device {
    endpoint: string;
    p256dh: string;
    auth: string;
}

/**
 * Chaves que provam aos serviços de notificação (Google, Apple, Mozilla, Microsoft) que o aviso é
 * deste app. Saem do AUTH_SECRET, para não haver mais um segredo a configurar. Se ele mudar, cada
 * aparelho se inscreve de novo quando a pessoa abrir o app.
 */
export function pushKeys() {
    const secret = process.env.AUTH_SECRET;
    if (!secret) throw new Error("AUTH_SECRET não configurado");
    const curve = createECDH("prime256v1");
    for (let i = 0; ; i++) {
        const key = Buffer.from(hkdfSync("sha256", secret, "", `planno:notificacoes:${i}`, 32));
        try {
            curve.setPrivateKey(key);
        } catch {
            continue; // Um número em 4 bilhões não serve como chave: tenta o seguinte.
        }
        return { publicKey: curve.getPublicKey("base64url"), privateKey: key.toString("base64url") };
    }
}

export function pushOptions(options: RequestOptions = {}): RequestOptions {
    const url = appUrl();
    // Contato exigido pelo padrão. Os serviços recusam um endereço sem https.
    const subject = url.startsWith("https://") ? url : "mailto:planno@example.com";
    return { timeout: 8_000, contentEncoding: "aes128gcm", vapidDetails: { subject, ...pushKeys() }, ...options };
}

/** Entrega uma notificação cifrada, que só o aparelho consegue ler. Lança erro com `statusCode` se for recusada. */
export async function deliver(device: Device, payload: string, options: RequestOptions) {
    await sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, pushOptions(options));
}
