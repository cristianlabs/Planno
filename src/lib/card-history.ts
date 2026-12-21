import { Prisma } from "@prisma/client";
import { cellText } from "@/lib/export";
import { prisma } from "@/lib/prisma";

type Db = Prisma.TransactionClient | typeof prisma;

/** Edições seguidas no mesmo campo, pela mesma pessoa, dentro deste tempo viram uma linha só. */
export const MERGE_WINDOW_MS = 10 * 60 * 1000;
/**
 * Campos digitados, em que cada salvamento é um rascunho do mesmo texto. Escolhas (status, data,
 * responsável, caixa) ficam cada uma na sua linha: mover o card de coluna em coluna é o histórico.
 */
const TYPED = new Set(["TITLE", "TEXT", "NUMBER", "URL", "EMAIL"]);
/** Quantas linhas a janela do card mostra. */
export const HISTORY_LIMIT = 100;
/** Textos guardados no histórico são cortados aqui. */
const MAX_TEXT = 120;

export type CardActivityType =
    | "CREATED"
    | "VALUE"
    | "CHECKLIST_ADDED"
    | "CHECKLIST_DONE"
    | "CHECKLIST_UNDONE"
    | "CHECKLIST_RENAMED"
    | "CHECKLIST_REMOVED"
    | "ATTACHMENT_ADDED"
    | "ATTACHMENT_REMOVED"
    | "REPEAT"
    | "TRASHED"
    | "RESTORED";

export interface ValueChange {
    propertyId: string;
    property: string;
    propertyType: string;
    from: string;
    to: string;
}

export const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text);

/** Grava uma linha no histórico do card. */
export function recordActivity(db: Db, rowId: string, actorId: string | null, type: CardActivityType, data: Prisma.InputJsonObject = {}) {
    return db.cardActivity.create({ data: { rowId, actorId, type, data } });
}

/** Título do card como texto, para citar no histórico. */
export async function rowTitle(db: Db, rowId: string) {
    const value = await db.databaseValue.findFirst({ where: { rowId, property: { type: "TITLE" } }, select: { value: true } });
    return clip(typeof value?.value === "string" ? value.value.trim() : "");
}

/** Nome de cada membro do workspace do quadro, para escrever responsáveis por extenso. */
export async function peopleOf(db: Db, databaseId: string) {
    const members = await db.workspaceMember.findMany({
        where: { workspace: { pages: { some: { database: { id: databaseId } } } } },
        select: { userId: true, user: { select: { name: true } } },
    });
    return new Map(members.map((m) => [m.userId, m.user.name]));
}

/**
 * Registra a troca de valor de um campo. Nada é gravado se o texto não mudou (salvar o mesmo
 * valor, ou um responsável que não é membro). Num campo digitado, se a última linha do card for a
 * mesma pessoa editando o mesmo campo há pouco, ela é atualizada; e some se o texto voltou ao de antes.
 * Mudança de uma automação: `actorId` vazio e `automation` com a regra, numa linha própria.
 */
export async function recordValueChange(
    db: Db,
    rowId: string,
    actorId: string | null,
    property: { id: string; name: string; type: string; config: unknown },
    before: unknown,
    after: unknown,
    people: ReadonlyMap<string, string>,
    { automation, now = new Date() }: { automation?: string; now?: Date } = {}
) {
    // Compara o texto inteiro: numa descrição longa, a mudança pode estar depois do corte.
    const fullTo = cellText(property, after, people);
    if (cellText(property, before, people) === fullTo) return;
    const from = clip(cellText(property, before, people));
    const to = clip(fullTo);

    const last = TYPED.has(property.type) && !automation
        ? await db.cardActivity.findFirst({ where: { rowId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] })
        : null;
    const lastData = last?.data as Partial<ValueChange> | undefined;
    if (
        last &&
        last.type === "VALUE" &&
        last.actorId === actorId &&
        lastData?.propertyId === property.id &&
        now.getTime() - last.createdAt.getTime() < MERGE_WINDOW_MS
    ) {
        // Voltou ao texto de antes da primeira edição. Um texto cortado não dá para comparar.
        if (lastData.from === to && fullTo.length <= MAX_TEXT) {
            await db.cardActivity.delete({ where: { id: last.id } });
        } else {
            await db.cardActivity.update({ where: { id: last.id }, data: { data: { ...lastData, property: property.name, to }, createdAt: now } });
        }
        return;
    }

    const data: ValueChange = { propertyId: property.id, property: property.name, propertyType: property.type, from, to };
    await db.cardActivity.create({ data: { rowId, actorId, type: "VALUE", data: { ...data, ...(automation && { automation }) }, createdAt: now } });
}
