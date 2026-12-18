/** A Vercel recusa pedidos acima de 4,5 MB, e o envio ocupa um pouco mais que o arquivo. */
export const MAX_FILE_SIZE = 4 * 1024 * 1024;
export const FILE_TOO_LARGE = "o arquivo passa do limite de 4 MB";

/** Só estes abrem direto no navegador. Os outros são baixados: um SVG ou HTML pode conter código. */
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"];

export const isImage = (mimeType: string) => IMAGE_TYPES.includes(mimeType);

export interface AttachmentInfo {
    id: string;
    name: string;
    mimeType: string;
    size: number;
}

export const attachmentUrl = (id: string) => `/api/attachments/${id}`;

/**
 * Imagem servida pelo próprio Planno. Um endereço de fora carregaria no navegador dos colegas e
 * contaria ao dono desse endereço quem abriu a página, de onde e quando.
 */
export const isAppImage = (src: string) => /^\/api\/attachments\/[A-Za-z0-9_-]+$/.test(src);

/** Imagem que o texto de uma página pode mostrar: do Planno, ou a mesma pelo endereço do link público. */
export const isPageImage = (src: unknown) =>
    typeof src === "string" && (isAppImage(src) || /^\/api\/public\/[A-Za-z0-9_-]+\/attachments\/[A-Za-z0-9_-]+$/.test(src));

/** Envia um arquivo para a página ou para um card dela. O erro traz a mensagem para mostrar. */
export async function uploadFile(pageId: string, file: File, rowId?: string): Promise<AttachmentInfo> {
    if (file.size > MAX_FILE_SIZE) throw new Error(`${file.name}: ${FILE_TOO_LARGE}.`);
    const body = new FormData();
    body.set("file", file);
    if (rowId) body.set("rowId", rowId);
    const res = await fetch(`/api/pages/${pageId}/attachments`, { method: "POST", body }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok) throw new Error(`${file.name}: ${data?.error ?? "não foi possível enviar"}.`);
    return data;
}
