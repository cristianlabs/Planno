import { z } from "zod";

/**
 * Serviços de notificação dos navegadores. O servidor faz pedidos ao endereço que o aparelho informa,
 * então só estes valem: senão, alguém poderia apontá-lo para dentro da rede do servidor.
 */
const SERVICES = [/^fcm\.googleapis\.com$/, /^jmt17\.google\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];

const endpoint = z.string().max(2000).refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return url.protocol === "https:" && !url.port && !url.username && SERVICES.some((s) => s.test(url.hostname));
}, "Este navegador usa um serviço de notificações que o Planno não conhece");

/** Chaves em base64url: um ponto da curva (65 bytes) e um segredo (16 bytes). */
const bytes = (size: number) =>
    z.string().max(200).regex(/^[\w-]+$/, "Chave inválida").refine((v) => Buffer.from(v, "base64url").length === size, "Chave inválida");

export const subscribeSchema = z.object({
    endpoint,
    keys: z.object({ p256dh: bytes(65), auth: bytes(16) }),
    /** Endereço anterior deste aparelho, que deixou de valer. */
    replaces: z.string().max(2000).optional(),
});

export const deviceSchema = z.object({ endpoint: z.string().min(1).max(2000) });
