import type { CardsTable } from "./export";

/** Nó do documento salvo pelo editor (Tiptap). */
export interface EditorNode {
    type: string;
    text?: string;
    attrs?: Record<string, unknown>;
    marks?: { type: string; attrs?: Record<string, unknown> }[];
    content?: EditorNode[];
}

type Mark = NonNullable<EditorNode["marks"]>[number];

/** Converte o documento do editor em Markdown; os cards de um quadro ou tabela vêm no fim, numa tabela. */
export function toMarkdown(title: string, doc: EditorNode | null, cards?: CardsTable) {
    const parts = [`# ${escapeText(title)}`, ...blocks(doc?.content)];
    if (cards && cards.headers.length > 0) parts.push(table(cards));
    return parts.join("\n\n") + "\n";
}

function table({ headers, rows }: CardsTable) {
    const line = (cells: string[]) => `| ${cells.map(tableCell).join(" | ")} |`;
    return [line(headers), `| ${headers.map(() => "---").join(" | ")} |`, ...rows.map(line)].join("\n");
}

/** Uma célula não pode quebrar a linha nem fechar a coluna antes da hora. */
function tableCell(text: string) {
    return escapeText(text).replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>").trim();
}

function blocks(nodes: EditorNode[] = []): string[] {
    return nodes.map(block).filter((text) => text !== "");
}

function block(node: EditorNode): string {
    const attrs = node.attrs ?? {};
    switch (node.type) {
        case "paragraph":
            return escapeLineStart(inline(node.content).trim());
        case "heading":
            return `${"#".repeat(Number(attrs.level) || 1)} ${inline(node.content).replace(/\s*\n/g, " ").trim()}`;
        case "bulletList":
            return list(node, () => "- ");
        case "orderedList":
            return list(node, (_, i) => `${(Number(attrs.start) || 1) + i}. `);
        case "taskList":
            return list(node, (item) => (item.attrs?.checked ? "- [x] " : "- [ ] "));
        case "blockquote":
            return prefixLines(blocks(node.content).join("\n\n"), "> ");
        case "callout":
            return prefixLines(`${attrs.emoji ?? "💡"} ${inline(node.content).trim()}`, "> ");
        case "codeBlock": {
            const code = plainText(node);
            const fence = fenceFor(code, 3);
            return `${fence}${attrs.language ?? ""}\n${code}\n${fence}`;
        }
        case "horizontalRule":
            return "---";
        case "image":
            return `![${escapeText(String(attrs.alt ?? ""))}](${linkTarget(attrs.src)})`;
        case "toggle": {
            const [summary, ...content] = node.content ?? [];
            const label = summary ? plainText(summary).replace(/&/g, "&amp;").replace(/</g, "&lt;") : "";
            return [`<details>\n<summary>${label}</summary>`, ...blocks(content), "</details>"].join("\n\n");
        }
        default:
            return blocks(node.content).join("\n\n");
    }
}

function list(node: EditorNode, marker: (item: EditorNode, index: number) => string) {
    return (node.content ?? [])
        .map((item, i) => {
            const bullet = marker(item, i);
            // O conteúdo se alinha ao texto do item; a caixinha "[ ]" já faz parte desse texto.
            const indent = " ".repeat(bullet.indexOf(" ") + 1);
            const body = (item.content ?? []).reduce((text, child) => {
                const next = block(child);
                if (!text || !next) return text || next;
                return text + (child.type.endsWith("List") ? "\n" : "\n\n") + next;
            }, "");
            return bullet + body.replace(/\n(?=[^\n])/g, `\n${indent}`);
        })
        .join("\n");
}

/** Trechos vizinhos com a mesma marca saem juntos: "**a *b***", e não "**a *****b***". */
function inline(nodes: EditorNode[] = []): string {
    let out = "";
    for (let i = 0; i < nodes.length;) {
        const marks = nodes[i].marks?.filter((m) => m.type !== "code") ?? [];
        if (marks.length === 0) {
            out += leaf(nodes[i++]);
            continue;
        }
        const runs = marks.map((mark) => {
            let end = i + 1;
            while (end < nodes.length && nodes[end].marks?.some((m) => sameMark(m, mark))) end++;
            return { mark, end };
        });
        const { mark, end } = runs.reduce((a, b) => (b.end > a.end ? b : a));
        const inner = nodes.slice(i, end).map((n) => ({ ...n, marks: n.marks?.filter((m) => !sameMark(m, mark)) }));
        out += wrap(mark, inline(inner));
        i = end;
    }
    return out;
}

function sameMark(a: Mark, b: Mark) {
    return a.type === b.type && a.attrs?.href === b.attrs?.href;
}

function leaf(node: EditorNode) {
    if (node.type === "hardBreak") return "  \n";
    const text = node.text ?? "";
    if (!node.marks?.some((m) => m.type === "code")) return escapeText(text);
    const fence = fenceFor(text, 1);
    const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
    return fence + pad + text + pad + fence;
}

function wrap(mark: Mark, text: string) {
    // Espaços ficam de fora: "**negrito **" não é reconhecido.
    const [, before, body, after] = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    if (!body) return text;
    const wrapped = {
        bold: `**${body}**`,
        italic: `*${body}*`,
        strike: `~~${body}~~`,
        underline: `<u>${body}</u>`,
        link: `[${body}](${linkTarget(mark.attrs?.href)})`,
    }[mark.type];
    return before + (wrapped ?? body) + after;
}

function escapeText(text: string) {
    return text.replace(/[\\`*[\]<~]|(?<!\w)_|_(?!\w)|&(?=#?\w+;)/g, "\\$&");
}

/** Evita que um parágrafo como "1. texto" ou "# texto" vire lista ou título. */
function escapeLineStart(text: string) {
    return text
        .replace(/^(?:#{1,6}(?=\s|$)|[-+](?=\s|$)|>|-{2,}\s*$|=+\s*$)/gm, "\\$&")
        .replace(/^(\d+)([.)])(?=\s|$)/gm, "$1\\$2");
}

function linkTarget(url: unknown) {
    const target = String(url ?? "");
    return /[\s()<>]/.test(target) ? `<${target.replace(/[<>]/g, encodeURIComponent)}>` : target;
}

function plainText(node: EditorNode): string {
    return node.type === "hardBreak" ? "\n" : (node.text ?? (node.content ?? []).map(plainText).join(""));
}

function prefixLines(text: string, prefix: string) {
    return text.split("\n").map((line) => (line ? prefix + line : prefix.trimEnd())).join("\n");
}

/** Cerca de crases maior que qualquer sequência dentro do código. */
function fenceFor(code: string, min: number) {
    const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
    return "`".repeat(Math.max(min, longest + 1));
}
