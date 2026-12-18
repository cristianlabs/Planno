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

/**
 * Ignora acentos e maiúsculas, sem mudar a posição das letras. A função planno_fold do banco (migration
 * indices_da_busca) faz o mesmo, e os índices da busca dependem dela: se uma mudar, a outra muda junto.
 */
export function fold(text: string) {
    return text.replace(/[À-ÿ]/g, (c) => c.normalize("NFD")[0]).toLowerCase();
}

/** Letras acentuadas que `fold` troca pela letra sem acento. */
const ACCENTED = Array.from({ length: 0x40 }, (_, i) => String.fromCharCode(0xc0 + i));

/**
 * Expressão regular do Postgres que acha `query` (já passada por `fold`) com qualquer acento e
 * maiúscula, inclusive com o acento guardado como sinal à parte. É a comparação das buscas curtas
 * demais para os índices. Nunca acha menos que `fold`; a mais, só em raros acentos de outras línguas.
 */
export function roughPattern(query: string) {
    const escape = (c: string) => (/[\\\]\[^$.|?*+(){}-]/.test(c) ? `\\${c}` : c);
    return [...query]
        .map((c) => {
            const variants = new Set([c, c.toUpperCase(), ...ACCENTED.filter((a) => fold(a) === c)]);
            const chars = [...variants].filter((v) => v.length === 1).map(escape).join("");
            return `[${chars}][\\u0300-\\u036f]*`;
        })
        .join("");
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
