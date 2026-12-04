import type { SelectOption } from "@/types/database";

/** Campo "Status" padrão, que vira as colunas do quadro. */
export function newStatusProperty(order: number) {
    const options: SelectOption[] = [
        { id: crypto.randomUUID(), name: "A fazer", color: "gray" },
        { id: crypto.randomUUID(), name: "Fazendo", color: "blue" },
        { id: crypto.randomUUID(), name: "Feito", color: "green" },
    ];
    return { name: "Status", type: "SELECT" as const, order, config: { options: options.map((o) => ({ ...o })) } };
}
