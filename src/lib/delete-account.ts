import { deleteWorkspaces } from "@/lib/delete-workspace";
import { prisma } from "@/lib/prisma";

/**
 * Apaga a conta e os workspaces em que a pessoa está sozinha. O que ela escreveu nos workspaces de
 * outros continua lá, sem o autor: é trabalho da equipe. Se ela é proprietária de um workspace com mais
 * gente, nada é apagado, e a resposta traz os nomes deles.
 */
export async function deleteAccount(userId: string): Promise<{ shared: string[] }> {
    return prisma.$transaction(async (tx) => {
        // Com a conta e os workspaces travados, ninguém entra neles nem passa outro para ela no meio do caminho.
        const [user] = await tx.$queryRaw<{ email: string }[]>`SELECT email FROM users WHERE id = ${userId} FOR UPDATE`;
        if (!user) return { shared: [] };
        await tx.$queryRaw`SELECT id FROM workspaces WHERE owner_id = ${userId} ORDER BY id FOR UPDATE`;
        const owned = await tx.workspace.findMany({
            where: { ownerId: userId },
            select: { id: true, name: true, _count: { select: { members: { where: { userId: { not: userId } } } } } },
        });
        const shared = owned.filter((w) => w._count.members > 0).map((w) => w.name);
        if (shared.length > 0) return { shared };

        await deleteWorkspaces(tx, owned.map((w) => w.id));

        // Os cards e os filtros guardam só o id da pessoa, sem ligação no banco.
        const me = JSON.stringify(userId);
        const boards = await tx.$queryRaw<{ id: string }[]>`
            WITH cleared AS (
                UPDATE database_values v SET value = v.value - ${userId}::text
                FROM database_properties p
                WHERE p.id = v.property_id AND p.type = 'PERSON' AND jsonb_typeof(v.value) = 'array' AND v.value @> ${me}::jsonb
                RETURNING p.database_id
            ), filters AS (
                DELETE FROM board_filters WHERE person = ${userId} RETURNING database_id
            )
            SELECT database_id AS id FROM cleared UNION SELECT database_id FROM filters`;
        await tx.database.updateMany({ where: { id: { in: boards.map((b) => b.id) } }, data: { version: { increment: 1 } } });

        // Registros guardados pelo e-mail.
        await tx.invite.deleteMany({ where: { email: user.email } });
        await tx.loginAttempt.deleteMany({ where: { key: { startsWith: `${user.email}|` } } });
        await tx.user.delete({ where: { id: userId } });
        return { shared: [] };
    }, { timeout: 50_000 });
}
