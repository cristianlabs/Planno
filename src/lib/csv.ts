/** Planilha lida de um CSV: o cabeçalho e as linhas, todas com o mesmo número de colunas. */
export interface Sheet {
    headers: string[];
    rows: string[][];
}

export class CsvError extends Error {}

/** Bytes do arquivo em texto. O Excel no Windows salva CSV em windows-1252, e não em UTF-8. */
export function decodeCsv(bytes: Uint8Array): string {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b)
        throw new CsvError("Este arquivo é do Excel (.xlsx). Abra a planilha e salve como CSV antes de importar.");
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder("windows-1252").decode(bytes);
    }
}

/** Separador da planilha: o que mais aparece na primeira linha, fora das aspas. O Excel em português usa ";". */
function findSeparator(text: string) {
    const counts = new Map([[";", 0], [",", 0], ["\t", 0]]);
    let quoted = false;
    for (const char of text) {
        if (char === '"') quoted = !quoted;
        else if (!quoted && char === "\n") break;
        else if (!quoted && counts.has(char)) counts.set(char, counts.get(char)! + 1);
    }
    return [...counts].reduce((best, item) => (item[1] > best[1] ? item : best))[0];
}

/** Todas as linhas do texto. Uma célula entre aspas pode ter separadores, quebras de linha e "" no lugar de ". */
function parseRows(text: string, separator: string) {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (quoted) {
            if (char !== '"') cell += char;
            else if (text[i + 1] === '"') { cell += '"'; i++; }
            else quoted = false;
        } else if (char === '"' && cell === "") quoted = true;
        else if (char === separator) { row.push(cell); cell = ""; }
        else if (char === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
        else cell += char;
    }
    if (quoted) throw new CsvError("O arquivo tem aspas abertas que não fecham. Salve a planilha como CSV de novo e tente outra vez.");
    if (cell !== "" || row.length > 0) rows.push([...row, cell]);
    return rows;
}

/** Lê o CSV. Linhas e colunas vazias, comuns no fim das planilhas do Excel, ficam de fora. */
export function parseCsv(source: string): Sheet {
    let text = source.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    // Linha que o Excel usa para declarar o separador.
    const declared = /^"?sep=(.)"?\n/i.exec(text);
    if (declared) text = text.slice(declared[0].length);

    const rows = parseRows(text, declared?.[1] ?? findSeparator(text))
        .map((row) => row.map((cell) => cell.trim()))
        .filter((row) => row.some(Boolean));
    if (rows.length < 2) throw new CsvError("A planilha precisa ter uma linha com os nomes das colunas e ao menos uma linha de dados.");

    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const used = Array.from({ length: width }, (_, i) => i).filter((i) => rows.some((row) => row[i]));
    const [header, ...data] = rows;
    return {
        headers: used.map((i) => header[i] || `Coluna ${i + 1}`),
        rows: data.map((row) => used.map((i) => row[i] ?? "")),
    };
}
