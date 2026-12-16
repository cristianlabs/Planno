import type { Prisma } from "@prisma/client";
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

/**
 * Avisa que o quadro mudou, para quem está com ele aberto buscar de novo. Toda rota que muda o que o
 * quadro mostra chama isto, sempre depois de gravar ou na mesma transação: antes, alguém poderia ler
 * a versão nova com os dados velhos.
 */
export const boardChanged = (db: Pick<Prisma.TransactionClient, "database">, databaseId: string) =>
    db.database.update({ where: { id: databaseId }, data: { version: { increment: 1 } }, select: { version: true } });
