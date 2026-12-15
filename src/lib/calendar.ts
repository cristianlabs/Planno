import { prisma } from "@/lib/prisma";

/** O que a tela do calendário recebe de cada evento: quem criou e a página ligada a ele. */
export const eventInclude = {
    createdBy: { select: { id: true, name: true } },
    page: { select: { id: true, title: true, icon: true, deleted: true } },
} as const;

type EventWithPage = { page: { id: string; title: string; icon: string | null; deleted: boolean } | null };

/** Página na lixeira não aparece como ligada: o link levaria a uma página que a pessoa não acha. */
export function serializeEvent<E extends EventWithPage>({ page, ...event }: E) {
    return { ...event, page: page && !page.deleted ? { id: page.id, title: page.title, icon: page.icon } : null };
}

/** A página só pode ser ligada a um evento do mesmo workspace, e não pode estar na lixeira. */
export async function linkablePage(pageId: string, workspaceId: string) {
    return prisma.page.findFirst({ where: { id: pageId, workspaceId, deleted: false }, select: { id: true } });
}
