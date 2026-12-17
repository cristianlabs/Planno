import { SELECT_COLORS, type DbProperty, type Person, type PropertyType, type SelectOption } from "@/types/database";
import type { Sheet } from "@/lib/csv";
import { MAX_OPTIONS } from "@/lib/options";

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_COLUMNS = 50;
export const MAX_IMPORT_CELL = 20_000;
const MAX_OPTION_NAME = 100;

/** Tipos de campo que a importação cria. */
export const NEW_FIELD_TYPES = ["TEXT", "NUMBER", "DATE", "SELECT", "MULTI_SELECT", "CHECKBOX"] as const;
export type NewFieldType = (typeof NEW_FIELD_TYPES)[number];

/** Para onde vai uma coluna da planilha: um campo do quadro, um campo novo, ou nenhum (null). */
export type ImportTarget = { propertyId: string } | { create: NewFieldType } | null;

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

// ---------------------------------------------------------------- valores

const pad = (n: number) => String(n).padStart(2, "0");

/** "04/12/2026", "4-12-26" ou "2026-12-04" em "2026-12-04". Datas com barra são sempre dia/mês/ano. */
export function parseDate(text: string): string | null {
    // Com fuso, como nas exportações do Trello: vale o dia no Brasil.
    if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
        const date = new Date(text);
        return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    }
    const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ].*)?$/.exec(text);
    const br = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:[ ,].*)?$/.exec(text);
    if (!iso && !br) return null;
    const [year, month, day] = iso
        ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
        : [Number(br![3]) + (br![3].length === 2 ? 2000 : 0), Number(br![2]), Number(br![1])];
    const date = new Date(Date.UTC(year, month - 1, day));
    // 31/02 viraria 03/03: só vale a data que existe.
    if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;
}

/** "1.234,56", "R$ 10" ou "1234.56" em número. Um ponto seguido de três dígitos separa milhares. */
export function parseNumber(text: string): number | null {
    let digits = text.replace(/R\$|\s/g, "");
    if (!/^[+-]?[\d.,]*\d[\d.,]*$/.test(digits)) return null;
    const comma = digits.lastIndexOf(",");
    const dot = digits.lastIndexOf(".");
    if (comma > dot) digits = digits.replace(/\./g, "").replace(",", ".");
    else if (comma !== -1) digits = digits.replace(/,/g, "");
    else if (/^[+-]?[1-9]\d{0,2}(\.\d{3})+$/.test(digits)) digits = digits.replace(/\./g, "");
    const number = Number(digits);
    return Number.isFinite(number) ? number : null;
}

const YES = new Set(["sim", "s", "x", "✓", "✔", "1", "true", "verdadeiro", "yes", "y"]);
const NO = new Set(["nao", "n", "0", "false", "falso", "no", "-"]);

export function parseCheckbox(text: string): boolean | null {
    const word = plain(text);
    return YES.has(word) ? true : NO.has(word) ? false : null;
}

const splitList = (text: string) => [...new Set(text.split(/[,;\n]/).map((item) => item.trim()).filter(Boolean))];

export interface ConvertedColumn {
    /** Um valor por linha, como o banco guarda. null é célula vazia. */
    values: (string | number | boolean | string[] | null)[];
    /** Opções do campo, com as novas no fim. */
    options: SelectOption[];
    /** Textos que não servem para este tipo de campo, sem repetir. */
    rejected: string[];
    /** Em quantas linhas algo ficou de fora. */
    rejectedRows: number;
}

/**
 * Converte os textos de uma coluna para o tipo do campo. O navegador usa para avisar antes de importar,
 * e o servidor, para gravar: os dois chegam ao mesmo resultado.
 */
export function convertColumn(type: PropertyType, texts: string[], options: SelectOption[], people: Pick<Person, "id" | "name">[]): ConvertedColumn {
    const all = [...options];
    const byName = new Map(all.map((o): [string, string] => [plain(o.name), o.id]).reverse());
    const rejected = new Set<string>();
    let rejectedRows = 0;

    function optionId(name: string) {
        const known = byName.get(plain(name));
        if (known) return known;
        if (all.length >= MAX_OPTIONS || name.length > MAX_OPTION_NAME) return null;
        const option = { id: crypto.randomUUID(), name, color: SELECT_COLORS[all.length % SELECT_COLORS.length] };
        all.push(option);
        byName.set(plain(name), option.id);
        return option.id;
    }
    /** Pessoa com este nome. Com dois membros de mesmo nome, não dá para saber qual é. */
    function personId(name: string) {
        const found = people.filter((p) => plain(p.name) === plain(name));
        return found.length === 1 ? found[0].id : null;
    }
    function list(text: string, find: (item: string) => string | null) {
        const ids: string[] = [];
        let failed = false;
        for (const item of splitList(text)) {
            const id = find(item);
            if (id === null) { rejected.add(item); failed = true; }
            else if (!ids.includes(id)) ids.push(id);
        }
        if (failed) rejectedRows++;
        return ids.length > 0 ? ids : null;
    }
    function single<T>(text: string, value: T | null) {
        if (value === null) { rejected.add(text); rejectedRows++; }
        return value;
    }

    const values = texts.map((raw) => {
        const text = raw.trim();
        if (!text) return null;
        switch (type) {
            case "NUMBER": return single(text, parseNumber(text));
            case "DATE": return single(text, parseDate(text));
            case "CHECKBOX": return single(text, parseCheckbox(text));
            case "SELECT": return single(text, optionId(text));
            case "MULTI_SELECT": return list(text, optionId);
            case "PERSON": return list(text, personId);
            default: return text;
        }
    });
    return { values, options: all, rejected: [...rejected], rejectedRows };
}

// ------------------------------------------------- sugestão de colunas

/** Outros nomes para os campos do quadro padrão, incluindo os da exportação do Trello. */
const SYNONYMS: [type: PropertyType, field: string | null, names: string[]][] = [
    ["TITLE", null, ["nome", "titulo", "tarefa", "atividade", "card", "cartao", "name", "title", "task", "card name"]],
    ["SELECT", "status", ["status", "situacao", "etapa", "coluna", "lista", "fase", "list name", "list"]],
    ["PERSON", null, ["responsavel", "responsaveis", "pessoa", "membros", "assignee", "members"]],
    ["TEXT", "descricao", ["descricao", "detalhes", "observacao", "observacoes", "notas", "description", "card description"]],
    ["DATE", null, ["prazo", "data", "vencimento", "entrega", "data de entrega", "due date", "due"]],
    ["MULTI_SELECT", null, ["etiquetas", "etiqueta", "tags", "tag", "labels"]],
];

const isTrello = (headers: string[]) => ["card id", "card name", "list name"].every((name) => headers.some((h) => plain(h) === name));

/** Tipo de um campo novo, pelo que a coluna tem. Na dúvida, texto, que nunca perde nada. */
function guessType(texts: string[]): NewFieldType {
    const filled = texts.filter(Boolean);
    if (filled.length === 0) return "TEXT";
    if (filled.every((t) => parseDate(t) !== null)) return "DATE";
    // Zeros à esquerda são de códigos, CEP ou telefone: como número, eles se perderiam.
    if (filled.every((t) => parseNumber(t) !== null && !/^0\d/.test(t) && t.replace(/\D/g, "").length <= 15)) return "NUMBER";
    return "TEXT";
}

/** Sugere para onde vai cada coluna. Cada campo do quadro recebe no máximo uma. */
export function suggestTargets({ headers, rows }: Sheet, properties: DbProperty[]): ImportTarget[] {
    const targets: (ImportTarget | undefined)[] = headers.map(() => undefined);
    const free = () => properties.filter((p) => !targets.some((t) => t && "propertyId" in t && t.propertyId === p.id));
    const trello = isTrello(headers);

    // Nome igual ao do campo vem antes dos nomes parecidos.
    headers.forEach((header, i) => {
        const property = free().find((p) => plain(p.name) === plain(header));
        if (property) targets[i] = { propertyId: property.id };
    });
    for (const [type, field, names] of SYNONYMS) {
        for (const name of names) {
            const i = headers.findIndex((h, index) => targets[index] === undefined && plain(h) === name);
            const property = free().find((p) => p.type === type && (!field || plain(p.name) === field));
            if (i !== -1 && property) targets[i] = { propertyId: property.id };
        }
    }
    const title = free().find((p) => p.type === "TITLE");
    const first = targets.indexOf(undefined);
    if (title && first !== -1) targets[first] = { propertyId: title.id };

    return targets.map((target, i) => {
        if (target !== undefined) return target;
        // O Trello exporta muitas colunas de controle, que só encheriam o quadro de campos.
        const texts = rows.map((row) => row[i]);
        return trello || !texts.some(Boolean) ? null : { create: guessType(texts) };
    });
}

const TRELLO_COLOR = /\s*\((?:green|yellow|orange|red|purple|blue|sky|lime|pink|black)(?:_dark|_light)?\)(?=,|$)/g;

/** Tira da exportação do Trello o que só faz sentido lá: a cor ao lado do nome de cada etiqueta. */
export function cleanTrello(sheet: Sheet): Sheet {
    if (!isTrello(sheet.headers)) return sheet;
    const labels = sheet.headers.findIndex((h) => plain(h) === "labels");
    return { ...sheet, rows: sheet.rows.map((row) => row.map((cell, i) => (i === labels ? cell.replace(TRELLO_COLOR, "") : cell))) };
}
