import type { EditorNode } from "./markdown";

/** Endereço que qualquer pessoa abre, sem entrar no Planno. */
export const publicPath = (token: string) => `/p/${token}`;

export const publicAttachmentPath = (token: string, attachmentId: string) => `/api/public/${token}/attachments/${attachmentId}`;

const ATTACHMENT = /^\/api\/attachments\/([A-Za-z0-9_-]+)$/;

/** Troca, num nó, o endereço do arquivo do Planno pelo endereço público; `found` recebe o id do arquivo. */
function rewrite(url: unknown, token: string, found: Set<string>) {
    if (typeof url !== "string") return url;
    const id = ATTACHMENT.exec(url)?.[1];
    if (!id) return url;
    found.add(id);
    return publicAttachmentPath(token, id);
}

/**
 * O texto da página como o link público mostra: imagens e arquivos da página passam a abrir pelo
 * link público. Devolve também os ids desses arquivos, os únicos que o link público serve.
 */
export function publicContent(doc: EditorNode | null, token: string) {
    const attachments = new Set<string>();
    function walk(node: EditorNode): EditorNode {
        const attrs = node.attrs && "src" in node.attrs ? { ...node.attrs, src: rewrite(node.attrs.src, token, attachments) } : node.attrs;
        const marks = node.marks?.map((m) =>
            m.type === "link" && m.attrs ? { ...m, attrs: { ...m.attrs, href: rewrite(m.attrs.href, token, attachments) } } : m
        );
        return {
            ...node,
            ...(attrs && { attrs }),
            ...(marks && { marks }),
            ...(node.content && { content: node.content.map(walk) }),
        };
    }
    return { doc: doc ? walk(doc) : null, attachments };
}

interface PublicProperty {
    type: string;
    config: unknown;
}

/** Campos que o link público mostra. Pessoa fica de fora: os nomes dos colegas não vão para fora. */
export const isPublicProperty = (p: PublicProperty) => p.type !== "PERSON";

/** Texto de um campo do card, como aparece no link público. */
export function publicCell(property: PublicProperty, value: unknown): string {
    if (value === null || value === undefined) return "";
    const options = ((property.config as { options?: { id: string; name: string }[] } | null)?.options ?? []);
    const option = (id: unknown) => options.find((o) => o.id === id)?.name ?? "";
    switch (property.type) {
        case "PERSON":
            return "";
        case "CHECKBOX":
            return value === true ? "✓" : "";
        case "SELECT":
            return option(value);
        case "MULTI_SELECT":
            return Array.isArray(value) ? value.map(option).filter(Boolean).join(", ") : "";
        case "DATE": {
            const m = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null;
            return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
        }
        default:
            return typeof value === "string" || typeof value === "number" ? String(value) : "";
    }
}
