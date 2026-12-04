import type { DbProperty, DbRow, SelectOption } from "@/types/database";

type Row = Pick<DbRow, "values">;
type Property = Pick<DbProperty, "id" | "type" | "config">;

export function cellValue(row: Row, propertyId: string): unknown {
    return row.values.find((v) => v.propertyId === propertyId)?.value ?? null;
}

/** Opção do primeiro campo de seleção, que também forma as colunas do quadro. */
export function cardStatus(row: Row, properties: Property[]) {
    const status = properties.find((p) => p.type === "SELECT");
    return status && status.config?.options?.find((o) => o.id === cellValue(row, status.id));
}

/** Quadros criados antes desta marcação já têm a coluna "Feito". */
export function isDoneColumn(option: SelectOption) {
    return option.done ?? option.name.trim().toLowerCase() === "feito";
}

/** Data do primeiro campo de data, no formato "2026-12-04". */
export function cardDueDate(row: Row, properties: Property[]) {
    const date = properties.find((p) => p.type === "DATE");
    const value = date && cellValue(row, date.id);
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** Hoje (ou daqui a `days` dias) no Brasil, para o servidor e o navegador concordarem. */
export function localDate(days = 0) {
    const date = new Date(`${new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}
