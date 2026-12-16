import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PublicContent } from "@/components/pages/PublicContent";
import type { EditorNode } from "@/lib/markdown";
import { prisma } from "@/lib/prisma";
import { isPublicProperty, publicCell, publicContent } from "@/lib/share";

type Props = { params: Promise<{ token: string }> };

/** Só o que o link público mostra. A página na lixeira, ou tirada do ar, não abre. */
const findPage = cache((token: string) =>
    prisma.page.findFirst({
        where: { shareToken: token, deleted: false },
        select: {
            title: true,
            icon: true,
            updatedAt: true,
            blocks: { where: { type: "TEXT" }, orderBy: { order: "asc" }, take: 1, select: { content: true } },
            database: {
                select: {
                    properties: { orderBy: { order: "asc" }, select: { id: true, name: true, type: true, config: true } },
                    rows: { where: { deletedAt: null }, orderBy: { order: "asc" }, select: { id: true, values: { select: { propertyId: true, value: true } } } },
                },
            },
        },
    })
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const page = await findPage((await params).token);
    // Quem tem o link lê; buscadores não guardam a página.
    return { title: page ? `${page.title} — Litto Planno` : "Litto Planno", robots: { index: false, follow: false } };
}

export default async function PublicPage({ params }: Props) {
    const { token } = await params;
    const page = await findPage(token);
    if (!page) notFound();

    const { doc } = publicContent((page.blocks[0]?.content as unknown as EditorNode | undefined) ?? null, token);
    const properties = page.database?.properties.filter(isPublicProperty) ?? [];
    const updated = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "long" }).format(page.updatedAt);

    return (
        <div className="min-h-screen bg-white dark:bg-neutral-950">
            <main className="mx-auto max-w-3xl px-4 pb-24 pt-12 sm:px-8 sm:pt-16">
                {page.icon && <div className="mb-3 text-5xl leading-none">{page.icon}</div>}
                <h1 className="mb-2 text-4xl font-bold text-neutral-900 dark:text-neutral-100">{page.title}</h1>
                <p className="mb-8 border-b border-neutral-100 pb-4 text-xs text-neutral-400 dark:border-neutral-800">Atualizada em {updated}</p>

                {doc && <PublicContent content={doc} />}

                {page.database && (
                    <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-neutral-50 text-xs text-neutral-500 dark:bg-neutral-900">
                                <tr>{properties.map((p) => <th key={p.id} className="whitespace-nowrap px-3 py-2 font-medium">{p.name}</th>)}</tr>
                            </thead>
                            <tbody>
                                {page.database.rows.map((row) => (
                                    <tr key={row.id} className="border-t border-neutral-100 dark:border-neutral-800">
                                        {properties.map((p) => (
                                            <td key={p.id} className="px-3 py-2 align-top text-neutral-800 dark:text-neutral-200">
                                                {publicCell(p, row.values.find((v) => v.propertyId === p.id)?.value)}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                                {page.database.rows.length === 0 && (
                                    <tr><td colSpan={properties.length} className="px-3 py-6 text-center text-neutral-400">Nenhum item.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                )}
            </main>
            <footer className="pb-8 text-center text-xs text-neutral-400">Publicado com Litto Planno</footer>
        </div>
    );
}
