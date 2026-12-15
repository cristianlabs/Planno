/** Campo de um quadro ou tabela, como as exportações precisam dele. */
export interface ExportProperty {
    id: string;
    name: string;
    type: string;
    config: unknown;
}

export interface ExportRow {
    values: { propertyId: string; value: unknown }[];
}

/** Os cards em texto: um cabeçalho com os nomes dos campos e uma linha por card. */
export interface CardsTable {
    headers: string[];
    rows: string[][];
}

/** Texto de um campo do card. `people` leva o id de cada membro ao nome. */
export function cellText(property: Omit<ExportProperty, "id" | "name">, value: unknown, people: ReadonlyMap<string, string>): string {
    if (value === null || value === undefined) return "";
    const options = (property.config as { options?: { id: string; name: string }[] } | null)?.options ?? [];
    const option = (id: unknown) => options.find((o) => o.id === id)?.name ?? "";
    switch (property.type) {
        case "PERSON":
            return Array.isArray(value) ? value.map((id) => people.get(String(id)) ?? "").filter(Boolean).join(", ") : "";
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

export function cardsTable(properties: ExportProperty[], rows: ExportRow[], people: ReadonlyMap<string, string>): CardsTable {
    return {
        headers: properties.map((p) => p.name),
        rows: rows.map((row) => properties.map((p) => cellText(p, row.values.find((v) => v.propertyId === p.id)?.value, people))),
    };
}

/** Nome do arquivo baixado, sem caracteres que o sistema de arquivos recusa. */
export function fileName(title: string, extension: string) {
    const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").trim().slice(0, 120) || "pagina";
    return `${base}.${extension}`;
}
