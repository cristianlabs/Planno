import { after } from "next/server";
import { isImage } from "@/lib/attachments";
import { reportError } from "@/lib/error-alerts";
import { prisma } from "@/lib/prisma";
import { currentPlace, newKey, storeAt, type Place } from "@/lib/storage";

const DAY = 24 * 60 * 60 * 1000;
/**
 * Um arquivo que nenhum anexo usa mais espera este tempo antes de ser apagado. Assim, um backup do
 * banco de até um mês atrás ainda encontra os arquivos dele.
 */
export const KEEP_UNUSED_DAYS = 30;

async function store(place: Place, data: Uint8Array) {
    const key = newKey();
    // Registra antes de enviar: se algo falhar no meio, a limpeza sabe que o arquivo existe.
    await prisma.storedFile.create({ data: { key, place } });
    await storeAt(place).put(key, data);
    return key;
}

/**
 * Guarda um arquivo novo e devolve os campos que o anexo grava. Se o armazenamento falhar, o arquivo
 * vai para o banco, para a pessoa não perder o envio; a rotina diária tenta movê-lo de novo.
 */
export async function saveFile(data: Uint8Array<ArrayBuffer>): Promise<{ data: Uint8Array<ArrayBuffer> } | { fileKey: string }> {
    const place = currentPlace();
    if (!place) return { data };
    try {
        return { fileKey: await store(place, data) };
    } catch (e) {
        console.error("O armazenamento de anexos falhou, e o arquivo ficou no banco:", e);
        after(() => reportError(e, { where: "guardar um anexo no armazenamento" }));
        return { data };
    }
}

interface SavedFile {
    name: string;
    mimeType: string;
    data: Uint8Array<ArrayBuffer> | null;
    file: { key: string; place: string } | null;
}

/** Entrega o anexo. Quem chama já conferiu se a pessoa pode vê-lo. */
export async function fileResponse(attachment: SavedFile, cacheControl: string) {
    let data = attachment.data;
    if (attachment.file) {
        const { key, place } = attachment.file;
        try {
            data = await storeAt(place).get(key);
            if (!data) throw new Error(`O arquivo ${key} não está no armazenamento`);
        } catch (e) {
            console.error("Não foi possível ler um anexo:", e);
            after(() => reportError(e, { where: "ler um anexo do armazenamento" }));
            return Response.json({ error: "Não foi possível abrir o arquivo agora. Tente de novo em alguns minutos." }, { status: 502 });
        }
    }

    const image = isImage(attachment.mimeType);
    const name = encodeURIComponent(attachment.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    return new Response(data, {
        headers: {
            "Content-Type": image ? attachment.mimeType : "application/octet-stream",
            "Content-Disposition": `${image ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": cacheControl,
        },
    });
}

/** Passa para o armazenamento os arquivos que ainda estão no banco, até acabar o tempo. */
async function moveFromDatabase(deadline: number) {
    const place = currentPlace();
    const inDatabase = { data: { not: null } };
    let moved = 0;
    if (place) {
        const waiting = await prisma.attachment.findMany({ where: inDatabase, orderBy: { createdAt: "asc" }, select: { id: true } });
        for (const { id } of waiting) {
            if (Date.now() > deadline) break;
            const attachment = await prisma.attachment.findUnique({ where: { id }, select: { data: true } });
            if (!attachment?.data) continue;
            const fileKey = await store(place, attachment.data);
            // Só depois de guardado lá o arquivo sai do banco.
            moved += (await prisma.attachment.updateMany({ where: { id, ...inDatabase }, data: { fileKey, data: null } })).count;
        }
    }
    return { moved, inDatabase: await prisma.attachment.count({ where: inDatabase }) };
}

/** Apaga do armazenamento os arquivos que nenhum anexo usa há mais de KEEP_UNUSED_DAYS. */
async function deleteUnused(deadline: number, now: Date) {
    const unused = { attachments: { none: {} } };
    // Um arquivo recém-enviado pode estar a um passo de ganhar o anexo dele.
    await prisma.storedFile.updateMany({
        where: { ...unused, unusedSince: null, createdAt: { lt: new Date(now.getTime() - DAY) } },
        data: { unusedSince: now },
    });
    // Voltou a ser usado, como ao restaurar um backup.
    await prisma.storedFile.updateMany({ where: { unusedSince: { not: null }, attachments: { some: {} } }, data: { unusedSince: null } });

    const old = await prisma.storedFile.findMany({ where: { ...unused, unusedSince: { lt: new Date(now.getTime() - KEEP_UNUSED_DAYS * DAY) } } });
    let deleted = 0;
    for (const { key, place } of old) {
        if (Date.now() > deadline) break;
        await storeAt(place).delete(key);
        await prisma.storedFile.deleteMany({ where: { key, ...unused } });
        deleted++;
    }
    return deleted;
}

/** Rotina diária dos anexos. Para no tempo dado e continua na próxima vez. */
export async function tidyFiles(maxMs: number, now = new Date()) {
    const deadline = Date.now() + maxMs;
    const { moved, inDatabase } = await moveFromDatabase(deadline);
    return { moved, inDatabase, deleted: await deleteUnused(deadline, now) };
}
