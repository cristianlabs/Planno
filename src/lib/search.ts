import type { EditorNode } from "@/lib/markdown";

export const SEARCH_KINDS = ["page", "card", "event", "comment"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export interface SearchResult {
    kind: SearchKind;
    href: string;
    title: string;
    icon: string | null;
    /** Nome do quadro, quando o resultado é um card. */
    board?: string;
    /** Linha curta ao lado do título: a data do evento, quem comentou. */
    detail?: string;
    /** Trecho do texto em que a busca foi encontrada. */
    snippet?: { before: string; match: string; after: string };
}

const accented = Array.from({ length: 64 }, (_, i) => String.fromCharCode(0xc0 + i)).filter((c) => c.normalize("NFD").length > 1);

/** Letras com acento e, na mesma posição, as letras sem acento. Também usadas na consulta ao banco. */
export const ACCENTED = accented.join("");
export const PLAIN = accented.map((c) => c.normalize("NFD")[0]).join("");

/** Ignora acentos e maiúsculas, sem mudar a posição das letras. */
export function fold(text: string) {
    return text.replace(/[À-ÿ]/g, (c) => c.normalize("NFD")[0]).toLowerCase();
}

/** `query` já deve ter passado por `fold`. */
export function findSnippet(text: string, query: string): SearchResult["snippet"] {
    const clean = text.normalize("NFC").replace(/\s+/g, " ");
    const start = fold(clean).indexOf(query);
    if (start < 0) return undefined;
    const end = start + query.length;
    return {
        before: (start > 30 ? "…" : "") + clean.slice(Math.max(0, start - 30), start),
        match: clean.slice(start, end),
        after: clean.slice(end, end + 80) + (clean.length > end + 80 ? "…" : ""),
    };
}

/** Texto do documento do editor, um item por parágrafo. */
export function paragraphs(node: EditorNode): string[] {
    const children = node.content ?? [];
    if (children.some((c) => c.type === "text")) return [children.map((c) => c.text ?? " ").join("")];
    return children.flatMap(paragraphs);
}
