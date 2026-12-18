"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { Star, Trash2, Archive, MoreHorizontal, Database, Download, CalendarDays, Copy, Printer, History, LayoutTemplate } from "lucide-react";
import { setEditableText } from "@/lib/editable-text";
import { fileName } from "@/lib/export";
import { ask, useLiveCheck } from "@/components/useLiveCheck";
import { clsx } from "clsx";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { usePagesStore } from "@/stores/pages";
import { useWorkspaceStore } from "@/stores/workspace";
import dynamic from "next/dynamic";
import { CommentsPanel } from "@/components/comments/CommentsPanel";
import { SharePanel } from "./SharePanel";
import { TemplateDialog } from "./TemplateDialog";

// Cada parte pesada só é baixada pela tela que a mostra: o editor de texto (Tiptap) não vai para os
// quadros, nem o quadro para as páginas de texto. O servidor continua gerando o HTML delas.
const TiptapEditor = dynamic(() => import("@/components/editor/TiptapEditor").then((m) => m.TiptapEditor));
const DatabasePage = dynamic(() => import("@/components/database/DatabasePage").then((m) => m.DatabasePage));
const CalendarView = dynamic(() => import("@/components/calendar/CalendarView").then((m) => m.CalendarView));
const VersionHistory = dynamic(() => import("./VersionHistory").then((m) => m.VersionHistory), { ssr: false });
import type { DatabaseData } from "@/types/database";

const CHECK_EVERY = 6_000;

interface WorkspaceMember {
    user: { id: string; name: string; avatarColor: string | null };
}

interface PageEditorProps {
    page: {
        id: string;
        title: string;
        icon?: string | null;
        cover?: string | null;
        favorite: boolean;
        archived: boolean;
        isDatabase: boolean;
        /** Código do link público, se a página está publicada. */
        shareToken?: string | null;
        /** Eventos do calendário ligados a esta página. Com algum, o calendário da página já abre visível. */
        eventCount?: number;
    };
    canEdit: boolean;
    role: string;
    initialContent: object | null;
    contentVersion: string | null;
    editorId: string;
    database: DatabaseData | null;
    currentUserId: string;
    workspaceMembers: WorkspaceMember[];
    workspaceId: string;
}

const EMOJI_LIST = ["📄", "📝", "⭐", "🏠", "💡", "📚", "🎯", "✅", "🗓️", "💰", "🚀", "🎨", "🌱", "❤️", "🔖"];

export function PageEditor({ page: initialPage, canEdit, role, initialContent, contentVersion, editorId, database, currentUserId, workspaceMembers, workspaceId }: PageEditorProps) {
    const router = useRouter();
    const [page, setPage] = useState(initialPage);
    const [db, setDb] = useState<DatabaseData | null>(database);
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);
    const [showMoreMenu, setShowMoreMenu] = useState(false);
    const moreMenuRef = useRef<HTMLDivElement>(null);

    // O menu "…" fecha ao tocar ou clicar fora dele, e com Esc.
    useEffect(() => {
        if (!showMoreMenu) return;
        function onPointerDown(e: PointerEvent) {
            if (!moreMenuRef.current?.contains(e.target as Node)) setShowMoreMenu(false);
        }
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape") setShowMoreMenu(false);
        }
        document.addEventListener("pointerdown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [showMoreMenu]);
    const [showPageCalendar, setShowPageCalendar] = useState((initialPage.eventCount ?? 0) > 0);
    const titleRef = useRef<HTMLDivElement>(null);
    const saveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** Título digitado que ainda espera a pausa de digitação para ser salvo. */
    const pendingTitle = useRef<string | null>(null);
    /** Título e ícone que estão no servidor, até onde esta tela sabe. */
    const known = useRef({ title: initialPage.title, icon: initialPage.icon ?? null });
    const patching = useRef(0);
    /** Conta as mudanças feitas aqui, para descartar uma resposta que chegou no meio de uma delas. */
    const edits = useRef(0);
    const { updatePage, setPages } = usePagesStore();
    const setCurrentWorkspace = useWorkspaceStore((s) => s.setCurrentWorkspace);
    const comments = {
        pageId: page.id,
        currentUserId,
        canComment: canEdit,
        canModerate: role === "OWNER" || role === "ADMIN",
        members: workspaceMembers.map((m) => m.user),
    };

    useEffect(() => {
        if (titleRef.current && page.title && page.title !== "Sem título") {
            titleRef.current.innerText = page.title;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Um link do sino ou da busca pode abrir uma página de outro workspace.
    useEffect(() => setCurrentWorkspace(workspaceId), [workspaceId, setCurrentWorkspace]);

    const patch = useCallback(
        async (data: Record<string, unknown>) => {
            edits.current++;
            patching.current++;
            const res = await fetch(`/api/pages/${page.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(data),
            }).finally(() => patching.current--);
            if (res.ok) {
                const updated = await res.json();
                // Só o que foi mudado aqui: se a resposta trouxe um título novo de outra pessoa, a próxima
                // consulta ainda precisa notar a diferença para trocar o que está na tela.
                if ("title" in data) known.current = { ...known.current, title: updated.title };
                if ("icon" in data) known.current = { ...known.current, icon: updated.icon };
                setPage((p) => ({ ...p, ...updated }));
                updatePage(page.id, updated);
            }
        },
        [page.id, updatePage]
    );

    // Título e ícone ao vivo. Só troca o que mudou no servidor: um título digitado aqui que não
    // conseguiu ser salvo continua na tela.
    useLiveCheck(page.id, CHECK_EVERY, async (isClosed) => {
        const busy = () => pendingTitle.current !== null || patching.current > 0;
        if (busy()) return true;
        const changed = await ask({ kind: "header", pageId: page.id, ...known.current });
        if (changed !== true) return changed === false;
        if (isClosed() || busy()) return true;
        const before = edits.current;
        const res = await fetch(`/api/pages/${page.id}/header`).catch(() => null);
        const fresh: { title: string; icon: string | null } | null = res?.ok ? await res.json().catch(() => null) : null;
        if (!fresh) return false;
        if (isClosed() || busy() || edits.current !== before) return true;

        const { title, icon } = known.current;
        if (fresh.title === title && fresh.icon === icon) return true;
        if (fresh.title !== title && titleRef.current)
            setEditableText(titleRef.current, fresh.title === "Sem título" ? "" : fresh.title);
        known.current = fresh;
        setPage((p) => ({ ...p, ...fresh }));
        updatePage(page.id, fresh);
        return true;
    });

    function onTitleInput() {
        if (!titleRef.current || !canEdit) return;
        edits.current++;
        const title = titleRef.current.innerText.trim() || "Sem título";
        pendingTitle.current = title;
        if (saveTimeout.current) clearTimeout(saveTimeout.current);
        saveTimeout.current = setTimeout(() => {
            pendingTitle.current = null;
            patch({ title });
            updatePage(page.id, { title });
        }, 600);
    }

    // Quem renomeia e sai logo em seguida, para outra tela ou fechando a aba, não perde o nome.
    useEffect(() => {
        const pageId = page.id;
        function flushTitle() {
            const title = pendingTitle.current;
            if (title === null) return;
            pendingTitle.current = null;
            if (saveTimeout.current) clearTimeout(saveTimeout.current);
            // keepalive: o pedido termina mesmo com a aba fechando.
            fetch(`/api/pages/${pageId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ title }),
                keepalive: true,
            }).catch(() => {});
            updatePage(pageId, { title });
        }
        window.addEventListener("pagehide", flushTitle);
        return () => {
            window.removeEventListener("pagehide", flushTitle);
            flushTitle();
        };
    }, [page.id, updatePage]);

    function onTitleKeyDown(e: React.KeyboardEvent) {
        if (e.key === "Enter") e.preventDefault();
    }

    async function toggleFavorite() {
        await patch({ favorite: !page.favorite });
    }

    async function moveToTrash() {
        await patch({ deleted: true });
        router.push("/inicio");
    }

    async function toggleArchive() {
        await patch({ archived: !page.archived });
        if (!page.archived) router.push("/inicio");
    }

    function pickEmoji(emoji: string) {
        setPage((p) => ({ ...p, icon: emoji }));
        patch({ icon: emoji });
        setShowEmojiPicker(false);
    }

    function removeIcon() {
        setPage((p) => ({ ...p, icon: null }));
        patch({ icon: null });
        setShowEmojiPicker(false);
    }

    const flushText = useRef<(() => Promise<boolean>) | null>(null);

    /** Salva o título e o texto digitados há pouco, para a exportação sair com eles. */
    async function saveBeforeExport() {
        if (pendingTitle.current !== null) {
            const title = pendingTitle.current;
            pendingTitle.current = null;
            if (saveTimeout.current) clearTimeout(saveTimeout.current);
            await patch({ title });
            updatePage(page.id, { title });
        }
        return (await flushText.current?.()) ?? true;
    }

    async function exportMarkdown() {
        setShowMoreMenu(false);
        if (!(await saveBeforeExport())) return alert("O texto ainda não foi salvo. Tente exportar de novo em instantes.");
        const res = await fetch(`/api/pages/${page.id}/export`).catch(() => null);
        if (!res?.ok) return alert("Não foi possível exportar a página.");
        const blob = new Blob([await res.text()], { type: "text/markdown" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName(page.title, "md");
        a.click();
        URL.revokeObjectURL(url);
    }

    async function exportPdf() {
        setShowMoreMenu(false);
        // A aba abre já, ainda no clique, para o navegador não bloquear como pop-up.
        const tab = window.open("about:blank", "_blank");
        if (!(await saveBeforeExport())) {
            tab?.close();
            return alert("O texto ainda não foi salvo. Tente exportar de novo em instantes.");
        }
        const path = `/imprimir/${page.id}`;
        if (tab) tab.location.href = path;
        else router.push(path);
    }

    const [showVersions, setShowVersions] = useState(false);

    /** Abre as versões do texto, já com o que foi digitado há pouco. */
    async function openVersions() {
        setShowMoreMenu(false);
        if (!((await flushText.current?.()) ?? true)) return alert("O texto ainda não foi salvo. Tente de novo em instantes.");
        setShowVersions(true);
    }

    const [showTemplate, setShowTemplate] = useState(false);
    const closeTemplate = useCallback(() => setShowTemplate(false), []);

    const [duplicating, setDuplicating] = useState(false);

    /** Duplica a página (com as subpáginas) e abre a cópia. */
    async function duplicatePage() {
        setShowMoreMenu(false);
        if (duplicating) return;
        setDuplicating(true);
        // O título digitado há pouco entra na cópia.
        if (pendingTitle.current !== null) {
            const title = pendingTitle.current;
            pendingTitle.current = null;
            if (saveTimeout.current) clearTimeout(saveTimeout.current);
            await patch({ title });
        }
        const res = await fetch(`/api/pages/${page.id}/duplicate`, { method: "POST" }).catch(() => null);
        const body = res ? await res.json().catch(() => ({})) : {};
        setDuplicating(false);
        if (!res?.ok) return alert(body.error ?? "Não foi possível duplicar a página.");
        // A lista é recarregada para trazer também as subpáginas copiadas.
        const list = await fetch(`/api/pages?workspaceId=${workspaceId}`).catch(() => null);
        if (list?.ok) setPages(await list.json());
        router.push(`/paginas/${body.id}`);
    }

    async function convertToDatabase() {
        setShowMoreMenu(false);
        const res = await fetch(`/api/pages/${page.id}/database`, { method: "POST" });
        if (res.ok) {
            const newDb = await res.json();
            setPage((p) => ({ ...p, isDatabase: true }));
            setDb(newDb);
        }
    }

    return (
        <div className="mx-auto max-w-5xl px-4 sm:px-8 pb-24 pt-8 sm:pt-16">
            {/* Icon */}
            <div className="relative mb-3">
                {page.icon ? (
                    <button
                        onClick={() => canEdit && setShowEmojiPicker((v) => !v)}
                        className="text-5xl leading-none transition-transform hover:scale-110"
                    >
                        {page.icon}
                    </button>
                ) : canEdit ? (
                    <button
                        onClick={() => setShowEmojiPicker((v) => !v)}
                        className="rounded-md px-2 py-1 text-xs text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                    >
                        + Adicionar ícone
                    </button>
                ) : null}

                {showEmojiPicker && (
                    <div className="absolute top-full z-50 mt-2 flex flex-wrap gap-1 rounded-xl border border-neutral-200 bg-white p-3 shadow-lg dark:border-neutral-800 dark:bg-neutral-900">
                        {EMOJI_LIST.map((e) => (
                            <button
                                key={e}
                                onClick={() => pickEmoji(e)}
                                className="rounded p-1 text-xl hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            >
                                {e}
                            </button>
                        ))}
                        <button
                            onClick={removeIcon}
                            className="mt-1 w-full rounded px-2 py-1 text-xs text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                            Remover ícone
                        </button>
                    </div>
                )}
            </div>

            {/* Title */}
            <div
                ref={titleRef}
                contentEditable={canEdit}
                suppressContentEditableWarning
                onInput={onTitleInput}
                onKeyDown={onTitleKeyDown}
                className={clsx(
                    "mb-4 min-h-[1.2em] w-full text-4xl font-bold text-neutral-900 outline-none dark:text-neutral-100",
                    !canEdit && "pointer-events-none select-none"
                )}
                data-placeholder="Sem título"
            />

            {/* Actions bar */}
            <div className="mb-8 flex items-center gap-1 border-b border-neutral-100 pb-4 dark:border-neutral-800">
                <Tooltip content={page.favorite ? "Remover dos favoritos" : "Adicionar aos favoritos"}>
                    <Button variant="ghost" size="sm" onClick={toggleFavorite}>
                        <Star
                            className={clsx("h-4 w-4", page.favorite ? "fill-yellow-400 text-yellow-400" : "text-neutral-400")}
                        />
                    </Button>
                </Tooltip>

                {canEdit && (
                    <>
                        <Tooltip content={page.archived ? "Desarquivar" : "Arquivar"}>
                            <Button variant="ghost" size="sm" onClick={toggleArchive}>
                                <Archive className="h-4 w-4 text-neutral-400" />
                            </Button>
                        </Tooltip>

                        <Tooltip content="Mover para lixeira" side="bottom">
                            <Button variant="ghost" size="sm" onClick={moveToTrash}>
                                <Trash2 className="h-4 w-4 text-neutral-400" />
                            </Button>
                        </Tooltip>

                        <SharePanel
                            pageId={page.id}
                            shareToken={page.shareToken ?? null}
                            onChange={(shareToken) => setPage((p) => ({ ...p, shareToken }))}
                        />
                    </>
                )}

                <div ref={moreMenuRef} className="relative ml-auto">
                    <Button variant="ghost" size="sm" onClick={() => setShowMoreMenu((v) => !v)} aria-label="Mais opções" aria-expanded={showMoreMenu}>
                        <MoreHorizontal className="h-4 w-4 text-neutral-400" />
                    </Button>

                    {showMoreMenu && (
                        <div className="absolute right-0 top-full z-50 mt-1 w-60 rounded-xl border text-left [&>button]:text-left border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
                            {canEdit && !page.isDatabase && (
                                <button
                                    onClick={convertToDatabase}
                                    className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                                >
                                    <Database className="h-4 w-4 text-neutral-500" />
                                    Converter em banco de dados
                                </button>
                            )}
                            {canEdit && (
                                <button
                                    onClick={duplicatePage}
                                    disabled={duplicating}
                                    className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:hover:bg-neutral-800"
                                >
                                    <Copy className="h-4 w-4 text-neutral-500" />
                                    Duplicar página
                                </button>
                            )}
                            {canEdit && page.isDatabase && (
                                <button
                                    onClick={() => { setShowMoreMenu(false); setShowTemplate(true); }}
                                    className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                                >
                                    <LayoutTemplate className="h-4 w-4 text-neutral-500" />
                                    Salvar como modelo
                                </button>
                            )}
                            {canEdit && !page.isDatabase && (
                                <button
                                    onClick={openVersions}
                                    className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                                >
                                    <History className="h-4 w-4 text-neutral-500" />
                                    Histórico de versões
                                </button>
                            )}
                            <button
                                onClick={exportMarkdown}
                                className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            >
                                <Download className="h-4 w-4 text-neutral-500" />
                                Exportar como Markdown
                            </button>
                            <button
                                onClick={exportPdf}
                                className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            >
                                <Printer className="h-4 w-4 text-neutral-500" />
                                Exportar como PDF
                            </button>
                            <button
                                onClick={() => { setShowPageCalendar((v) => !v); setShowMoreMenu(false); }}
                                className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            >
                                <CalendarDays className="h-4 w-4 text-neutral-500" />
                                {showPageCalendar ? "Ocultar calendário" : "Adicionar calendário"}
                            </button>
                            {page.isDatabase && (
                                <p className="px-3 py-2 text-xs text-neutral-400">Esta página é um banco de dados</p>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {showVersions && <VersionHistory pageId={page.id} onClose={() => setShowVersions(false)} />}

            {showTemplate && <TemplateDialog pageId={page.id} title={page.title} onClose={closeTemplate} />}

            {/* Content: editor ou banco de dados */}
            {page.isDatabase && db ? (
                <DatabasePage db={db} canEdit={canEdit} isOwner={role === "OWNER"} comments={comments} />
            ) : (
                <TiptapEditor
                    pageId={page.id}
                    canEdit={canEdit}
                    initialContent={initialContent}
                    contentVersion={contentVersion}
                    editorId={editorId}
                    flushRef={flushText}
                />
            )}

            {/* Page calendar */}
            {showPageCalendar && (
                <div className="mt-10 border-t border-neutral-100 pt-8 dark:border-neutral-800">
                    <div className="mb-4 flex items-center gap-2">
                        <CalendarDays className="h-5 w-5 text-blue-600" />
                        <h3 className="font-semibold text-neutral-800 dark:text-neutral-200">Calendário desta página</h3>
                    </div>
                    <p className="-mt-2 mb-4 text-sm text-neutral-500">
                        Os eventos criados aqui ficam ligados a esta página e aparecem também no Calendário do workspace.
                    </p>
                    <CalendarView
                        workspaceId={workspaceId}
                        pageId={page.id}
                        currentUserId={currentUserId}
                        canEdit={canEdit}
                        canModerate={comments.canModerate}
                    />
                </div>
            )}

            <CommentsPanel {...comments} />
        </div>
    );
}
