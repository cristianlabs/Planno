"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FileText, Database, Star, ChevronRight, Plus, Search, Grid3x3, List } from "lucide-react";
import { clsx } from "clsx";
import { usePagesStore } from "@/stores/pages";
import { NewBoardButton, type TemplateItem } from "./NewBoardButton";

interface PageItem {
    id: string;
    title: string;
    icon: string | null;
    favorite: boolean;
    isDatabase: boolean;
    updatedAt: string;
    childCount: number;
    workspace?: { id: string; name: string; icon: string | null };
}

interface Props {
    currentWorkspaceId: string;
    workspacePages: PageItem[];
    myPages: PageItem[];
    archivedPages: PageItem[];
    /** Modelos de quadro do workspace. */
    templates: TemplateItem[];
    userId: string;
}

type ViewMode = "grid" | "list";
type ActiveTab = "workspace" | "minhas" | "arquivadas";

export function PaginasAreaClient({ currentWorkspaceId, workspacePages, myPages, archivedPages, templates }: Props) {
    const router = useRouter();
    const addPage = usePagesStore((s) => s.addPage);
    const [tab, setTab] = useState<ActiveTab>("workspace");
    const [viewMode, setViewMode] = useState<ViewMode>("grid");
    const [search, setSearch] = useState("");
    const [creating, setCreating] = useState(false);

    const pages = { workspace: workspacePages, minhas: myPages, arquivadas: archivedPages }[tab];
    const filtered = pages.filter((p) =>
        (p.title || "Sem título").toLowerCase().includes(search.toLowerCase())
    );

    async function createPage(board = false) {
        setCreating(true);
        const res = await fetch("/api/pages", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ workspaceId: currentWorkspaceId, ...(board && { title: "Novo quadro" }) }),
        });
        if (res.ok) {
            const page = await res.json();
            addPage({ ...page, _count: { children: 0, blocks: 0 } });
            if (board) {
                await fetch(`/api/pages/${page.id}/database`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ template: "board" }),
                });
            }
            router.push(`/paginas/${page.id}`);
        }
        setCreating(false);
    }

    async function createFromTemplate(templateId: string) {
        setCreating(true);
        const res = await fetch(`/api/templates/${templateId}`, { method: "POST" }).catch(() => null);
        const body = await res?.json().catch(() => null);
        if (res?.ok) {
            addPage(body);
            router.push(`/paginas/${body.id}`);
        } else {
            alert(body?.error ?? "Não foi possível criar o quadro.");
        }
        setCreating(false);
    }

    function formatDate(iso: string) {
        return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
    }

    return (
        <div className="mx-auto max-w-5xl px-4 sm:px-8 pb-24 pt-8 sm:pt-12">
            {/* Header */}
            <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">Páginas</h1>
                    <p className="mt-1 text-sm text-neutral-500">
                        {{ workspace: "Todas as páginas do workspace", minhas: "Páginas que você criou", arquivadas: "Abra uma página para desarquivá-la" }[tab]}
                    </p>
                </div>
                <div className="flex gap-2">
                    <NewBoardButton
                        key={currentWorkspaceId}
                        templates={templates}
                        disabled={creating}
                        onCreate={(templateId) => (templateId ? createFromTemplate(templateId) : createPage(true))}
                    />
                    <button
                        onClick={() => createPage()}
                        disabled={creating}
                        className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                        <Plus className="h-4 w-4" />
                        Nova página
                    </button>
                </div>
            </div>

            {/* Tabs + controls */}
            <div className="mb-5 flex flex-wrap items-center gap-3">
                <div className="flex gap-1 rounded-xl border border-neutral-200 bg-neutral-50 p-1 dark:border-neutral-800 dark:bg-neutral-900">
                    {([["workspace", "Workspace"], ["minhas", "Minhas páginas"], ["arquivadas", "Arquivadas"]] as [ActiveTab, string][]).map(([t, label]) => (
                        <button
                            key={t}
                            onClick={() => { setTab(t); setSearch(""); }}
                            className={clsx(
                                "rounded-lg px-4 py-1.5 text-sm font-medium transition-colors",
                                tab === t
                                    ? "bg-white text-neutral-900 shadow-sm dark:bg-neutral-800 dark:text-neutral-100"
                                    : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
                            )}
                        >
                            {label}
                        </button>
                    ))}
                </div>

                <div className="relative flex-1 max-w-xs">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Filtrar páginas…"
                        className="w-full rounded-lg border border-neutral-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
                    />
                </div>

                <div className="ml-auto flex gap-1 rounded-lg border border-neutral-200 p-1 dark:border-neutral-700">
                    <button
                        onClick={() => setViewMode("grid")}
                        className={clsx("rounded p-1.5", viewMode === "grid" ? "bg-neutral-100 dark:bg-neutral-700" : "text-neutral-400 hover:text-neutral-600")}
                    >
                        <Grid3x3 className="h-4 w-4" />
                    </button>
                    <button
                        onClick={() => setViewMode("list")}
                        className={clsx("rounded p-1.5", viewMode === "list" ? "bg-neutral-100 dark:bg-neutral-700" : "text-neutral-400 hover:text-neutral-600")}
                    >
                        <List className="h-4 w-4" />
                    </button>
                </div>
            </div>

            {/* Count */}
            <p className="mb-4 text-xs text-neutral-400">
                {filtered.length} {filtered.length === 1 ? "página" : "páginas"}
                {search && ` para "${search}"`}
            </p>

            {/* Empty */}
            {filtered.length === 0 && (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-neutral-200 py-16 dark:border-neutral-800">
                    <FileText className="h-10 w-10 text-neutral-300" />
                    <p className="text-sm text-neutral-400">
                        {search ? "Nenhuma página encontrada" : tab === "arquivadas" ? "Nenhuma página arquivada" : "Nenhuma página ainda"}
                    </p>
                    {!search && tab !== "arquivadas" && (
                        <button onClick={() => createPage()} disabled={creating} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
                            Criar primeira página
                        </button>
                    )}
                </div>
            )}

            {/* Grid view */}
            {filtered.length > 0 && viewMode === "grid" && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {filtered.map((page) => (
                        <Link
                            key={page.id}
                            href={`/paginas/${page.id}`}
                            className="group relative flex flex-col gap-2 rounded-xl border border-neutral-200 bg-white p-4 transition-all hover:border-blue-300 hover:shadow-sm dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-blue-700"
                        >
                            <div className="flex items-start justify-between">
                                <span className="text-2xl leading-none">
                                    {page.icon ?? (page.isDatabase ? "🗃️" : "📄")}
                                </span>
                                <div className="flex items-center gap-1.5">
                                    {page.favorite && <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />}
                                    {page.isDatabase && <Database className="h-3.5 w-3.5 text-blue-500" />}
                                </div>
                            </div>
                            <div>
                                <p className="line-clamp-2 text-sm font-medium text-neutral-900 dark:text-neutral-100">
                                    {page.title || "Sem título"}
                                </p>
                                {page.childCount > 0 && (
                                    <p className="mt-0.5 text-xs text-neutral-400">{page.childCount} sub{page.childCount === 1 ? "página" : "páginas"}</p>
                                )}
                            </div>
                            <div className="mt-auto">
                                {tab === "minhas" && page.workspace && (
                                    <p className="mb-1 truncate text-[10px] font-medium text-blue-600">
                                        {page.workspace.icon ?? page.workspace.name[0]} {page.workspace.name}
                                    </p>
                                )}
                                <p className="text-[10px] text-neutral-400">{formatDate(page.updatedAt)}</p>
                            </div>
                            <ChevronRight className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-300 opacity-0 transition-opacity group-hover:opacity-100" />
                        </Link>
                    ))}
                </div>
            )}

            {/* List view */}
            {filtered.length > 0 && viewMode === "list" && (
                <div className="flex flex-col divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                    {filtered.map((page) => (
                        <Link
                            key={page.id}
                            href={`/paginas/${page.id}`}
                            className="flex items-center gap-3 bg-white px-4 py-3 transition-colors hover:bg-neutral-50 dark:bg-neutral-900 dark:hover:bg-neutral-800/50"
                        >
                            <span className="text-xl leading-none w-7 shrink-0 text-center">
                                {page.icon ?? (page.isDatabase ? "🗃️" : "📄")}
                            </span>
                            <div className="flex-1 min-w-0">
                                <p className="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                                    {page.title || "Sem título"}
                                </p>
                                {tab === "minhas" && page.workspace && (
                                    <p className="text-xs text-blue-600">
                                        {page.workspace.icon ?? page.workspace.name[0]} {page.workspace.name}
                                    </p>
                                )}
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                                {page.childCount > 0 && (
                                    <span className="text-xs text-neutral-400">{page.childCount} sub</span>
                                )}
                                {page.favorite && <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />}
                                {page.isDatabase && <Database className="h-3.5 w-3.5 text-blue-500" />}
                                <span className="text-xs text-neutral-400">{formatDate(page.updatedAt)}</span>
                                <ChevronRight className="h-4 w-4 text-neutral-300" />
                            </div>
                        </Link>
                    ))}
                </div>
            )}
        </div>
    );
}
