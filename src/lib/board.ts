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
 * a versão nova com os dados velhos. Os cards que os gatilhos do banco marcaram como mudados recebem a
 * versão nova, para a tela buscar só eles. É um comando só, e pode entrar em `prisma.$transaction([...])`.
 */
export const boardChanged = (db: Pick<Prisma.TransactionClient, "$queryRaw">, databaseId: string) =>
    db.$queryRaw<{ version: number }[]>`
        WITH bumped AS (
            UPDATE databases SET version = version + 1 WHERE id = ${databaseId} RETURNING version
        ), stamped AS (
            UPDATE database_rows SET changed_version = (SELECT version FROM bumped), changed_pending = false
            WHERE database_id = ${databaseId} AND changed_pending
        )
        SELECT version FROM bumped`;
