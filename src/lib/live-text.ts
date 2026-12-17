import type { Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";

/**
 * Deixa o documento do editor igual a `next`, trocando só o trecho que mudou: o cursor, a seleção e
 * a rolagem de quem está com a página aberta continuam onde estavam.
 */
export function replaceChanged(tr: Transaction, next: Node): Transaction {
    const start = tr.doc.content.findDiffStart(next.content);
    const end = tr.doc.content.findDiffEnd(next.content);
    if (start === null || !end) return tr;
    // Com texto repetido, o fim da diferença pode cair antes do começo: "aa" que virou "aaa".
    const overlap = Math.max(0, start - Math.min(end.a, end.b));
    try {
        tr.replace(start, end.a + overlap, next.slice(start, end.b + overlap));
    } catch {
        // Cai na troca inteira, abaixo.
    }
    if (tr.doc.eq(next)) return tr;
    // O trecho não encaixou sozinho, como ao mudar o tipo de uma lista: troca o texto todo.
    return tr.replaceWith(0, tr.doc.content.size, next.content);
}
