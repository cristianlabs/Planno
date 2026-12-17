import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { AwsClient } from "aws4fetch";

/**
 * Onde os arquivos dos anexos ficam fora do banco:
 * - S3: qualquer serviço compatível (Cloudflare R2, AWS S3, Neon). Para a Vercel.
 * - DISK: uma pasta do servidor. Para o servidor próprio.
 * Sem nenhum dos dois configurado, os arquivos continuam no banco.
 */
export type Place = "S3" | "DISK";

interface Store {
    put(key: string, data: Uint8Array): Promise<void>;
    /** null: o arquivo não existe. */
    get(key: string): Promise<Uint8Array<ArrayBuffer> | null>;
    /** Apagar o que já não existe não é erro. */
    delete(key: string): Promise<void>;
}

const TIMEOUT = 15_000;

function s3(): Store {
    const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION } = process.env;
    if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY)
        throw new Error("Armazenamento incompleto: preencha S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID e S3_SECRET_ACCESS_KEY");
    const client = new AwsClient({ accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY, region: S3_REGION || "auto", service: "s3", retries: 2 });
    const request = async (method: string, key: string, body?: Uint8Array) => {
        const res = await client.fetch(`${S3_ENDPOINT.replace(/\/+$/, "")}/${S3_BUCKET}/${key}`, {
            method,
            body: body as BodyInit | undefined,
            headers: body && { "Content-Type": "application/octet-stream" },
            signal: AbortSignal.timeout(TIMEOUT),
        });
        if (res.ok) return res;
        const reason = (await res.text().catch(() => "")).match(/<Code>(\w+)<\/Code>/)?.[1] ?? "";
        // Só o arquivo que falta: um bucket com o nome errado também responde 404.
        if (res.status === 404 && reason !== "NoSuchBucket") return null;
        throw new Error(`O armazenamento recusou o pedido (${[method, res.status, reason].filter(Boolean).join(" ")})`);
    };
    return {
        async put(key, data) {
            if (!(await request("PUT", key, data))) throw new Error("O armazenamento recusou o pedido (PUT 404)");
        },
        async get(key) {
            const res = await request("GET", key);
            return res && new Uint8Array(await res.arrayBuffer());
        },
        async delete(key) {
            await request("DELETE", key);
        },
    };
}

function disk(): Store {
    const root = process.env.ATTACHMENTS_DIR;
    if (!root) throw new Error("ATTACHMENTS_DIR não está configurado, e há anexos guardados nessa pasta");
    const path = (key: string) => resolve(/* turbopackIgnore: true */ root, key);
    return {
        async put(key, data) {
            await mkdir(dirname(path(key)), { recursive: true });
            // Escreve com outro nome e troca no fim: nunca existe um arquivo pela metade com o nome certo.
            const partial = `${path(key)}.parcial`;
            await writeFile(partial, data);
            await rename(partial, path(key));
        },
        async get(key) {
            try {
                return new Uint8Array(await readFile(path(key)));
            } catch (e) {
                if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
                return null;
            }
        },
        async delete(key) {
            await rm(path(key), { force: true });
        },
    };
}

/** O armazenamento onde um arquivo já está. Lança erro se ele não está mais configurado. */
export const storeAt = (place: string) => (place === "S3" ? s3() : disk());

/** Onde os arquivos novos são guardados. null: no banco. */
export const currentPlace = (): Place | null => (process.env.S3_BUCKET ? "S3" : process.env.ATTACHMENTS_DIR ? "DISK" : null);

/** Nome sorteado, dividido em pastas para nenhuma ficar com arquivos demais. O nome original só fica no banco. */
export function newKey() {
    const id = randomUUID();
    return `anexos/${id.slice(0, 2)}/${id}`;
}
