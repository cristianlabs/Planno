import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { PrintOnLoad } from "@/components/pages/PrintOnLoad";
import { PublicContent } from "@/components/pages/PublicContent";
import { auth } from "@/lib/auth";
import { loadExportPage } from "@/lib/export-page";

type Props = { params: Promise<{ pageId: string }> };

const findPage = cache(async (pageId: string) => {
    const session = await auth();
    if (!session?.user?.id) redirect("/login");
    return loadExportPage(pageId, session.user.id);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const page = await findPage((await params).pageId);
    // O título vira o nome sugerido do arquivo PDF.
    return { title: page?.title || "Página", robots: { index: false, follow: false } };
}

/** A página pronta para imprimir ou salvar em PDF: sempre clara, sem menus. */
export default async function PrintPage({ params }: Props) {
    const page = await findPage((await params).pageId);
    if (!page) notFound();

    const updated = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "long" }).format(page.updatedAt);

    return (
        <div className="min-h-screen bg-white text-neutral-900 [color-scheme:light]">
            <PrintOnLoad hasText={!!page.doc} />
            <main className="mx-auto max-w-3xl px-6 pb-16 pt-10 print:max-w-none print:p-0">
                {page.icon && <div className="mb-3 text-5xl leading-none">{page.icon}</div>}
                <h1 className="mb-2 text-4xl font-bold">{page.title || "Sem título"}</h1>
                <p className="mb-8 border-b border-neutral-200 pb-4 text-xs text-neutral-500">Atualizada em {updated}</p>

                {page.doc && <PublicContent content={page.doc} className="" />}

                {page.cards && (
                    <table className="mt-6 w-full border-collapse text-left text-sm">
                        <thead className="text-xs text-neutral-500">
                            <tr>{page.cards.headers.map((h, i) => <th key={i} className="border-b border-neutral-300 px-2 py-1.5 font-medium">{h}</th>)}</tr>
                        </thead>
                        <tbody>
                            {page.cards.rows.map((row, r) => (
                                <tr key={r} className="break-inside-avoid">
                                    {row.map((cell, c) => <td key={c} className="whitespace-pre-wrap border-b border-neutral-100 px-2 py-1.5 align-top">{cell}</td>)}
                                </tr>
                            ))}
                            {page.cards.rows.length === 0 && (
                                <tr><td colSpan={page.cards.headers.length} className="px-2 py-4 text-center text-neutral-400">Nenhum item.</td></tr>
                            )}
                        </tbody>
                    </table>
                )}
            </main>
        </div>
    );
}
