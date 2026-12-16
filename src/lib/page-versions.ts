import { isDeepStrictEqual } from "node:util";
import type { Prisma } from "@prisma/client";
import type { EditorNode } from "@/lib/markdown";

type Tx = Prisma.TransactionClient;

/** O editor salva a cada pausa: os salvamentos da mesma pessoa neste intervalo formam uma versão só. */
export const VERSION_WINDOW_MS = 10 * 60 * 1000;
/** Apagar isto de uma vez, em letras, começa uma versão nova, para o trecho apagado não se perder. */
export const BIG_CUT = 200;
/** Versões guardadas por página. Passando disso, a mais antiga sai. */
export const MAX_VERSIONS = 100;

/** Tamanho do texto em letras. Uma imagem conta como um trecho grande. */
function size(node: EditorNode): number {
    if (node.type === "image") return BIG_CUT;
    return (node.text?.length ?? 0) + (node.content ?? []).reduce((sum, child) => sum + size(child), 0);
}

/**
 * Guarda no histórico o texto que acabou de ser salvo. Precisa rodar na mesma transação, com a
 * página travada. `previous` é o texto que estava na página: se ela ainda não tem histórico, ele
 * vira a primeira versão, para também dar para voltar a ele.
 */
export async function recordVersion(
    tx: Tx,
    pageId: string,
    authorId: string,
    previous: { content: Prisma.JsonValue; updatedAt: Date } | null,
    content: Prisma.InputJsonObject,
    { restoredFrom, now = new Date() }: { restoredFrom?: Date; now?: Date } = {}
) {
    let last = await tx.pageVersion.findFirst({ where: { pageId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    if (!last && previous) {
        const { content: text, updatedAt } = previous;
        last = await tx.pageVersion.create({
            data: { pageId, content: text as Prisma.InputJsonValue, createdAt: updatedAt, savedAt: updatedAt },
        });
    }
    if (last && isDeepStrictEqual(last.content, JSON.parse(JSON.stringify(content)))) return;

    if (
        last &&
        !restoredFrom &&
        !last.restoredFrom &&
        last.authorId === authorId &&
        // Conta do começo da versão: quem escreve a tarde inteira sem parar também ganha várias.
        now.getTime() - last.createdAt.getTime() < VERSION_WINDOW_MS &&
        size(last.content as unknown as EditorNode) - size(content as unknown as EditorNode) < BIG_CUT
    ) {
        await tx.pageVersion.update({ where: { id: last.id }, data: { content, savedAt: now } });
        return;
    }

    await tx.pageVersion.create({ data: { pageId, authorId, content, restoredFrom, createdAt: now, savedAt: now } });
    const old = await tx.pageVersion.findMany({
        where: { pageId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: MAX_VERSIONS, select: { id: true },
    });
    if (old.length > 0) await tx.pageVersion.deleteMany({ where: { id: { in: old.map((v) => v.id) } } });
}

/**
 * Papel da pessoa na página, para o histórico. Convidados não veem: uma versão antiga pode ter um
 * trecho que foi tirado justamente para eles não lerem.
 */
export async function versionsAccess(tx: Pick<Tx, "workspaceMember">, pageId: string, userId: string) {
    const member = await tx.workspaceMember.findFirst({
        where: { userId, workspace: { pages: { some: { id: pageId } } } }, select: { role: true },
    });
    if (!member) return Response.json({ error: "Não encontrado" }, { status: 404 });
    if (member.role === "GUEST") return Response.json({ error: "Sem permissão" }, { status: 403 });
    return null;
}
