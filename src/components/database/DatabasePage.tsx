"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { Table2, Columns, Calendar, FileUp, List, Plus, Zap, BarChart3 } from "lucide-react";
import type { DatabaseData, ViewType } from "@/types/database";
import type { CommentsPanelProps } from "@/components/comments/CommentsPanel";
import { FilterBar } from "./FilterBar";
import { KanbanView } from "./KanbanView";
import { TableView } from "./TableView";
import { formatDate } from "./CellRenderer";
import { BoardCalendarView } from "./BoardCalendarView";
import { useDatabase } from "./useDatabase";
import { useFilters } from "./useFilters";
import { clsx } from "clsx";

// Só no navegador: a janela é desenhada no document.body, que não existe no servidor.
const CardDialog = dynamic(() => import("./CardDialog").then((m) => m.CardDialog), { ssr: false });

const ImportDialog = dynamic(() => import("./ImportDialog").then((m) => m.ImportDialog), { ssr: false });
const ReportDialog = dynamic(() => import("./ReportDialog").then((m) => m.ReportDialog), { ssr: false });
const AutomationsDialog = dynamic(() => import("./AutomationsDialog").then((m) => m.AutomationsDialog), { ssr: false });

const VIEW_ICONS: Record<ViewType, React.ReactNode> = {
    TABLE: <Table2 className="h-3.5 w-3.5" />,
    KANBAN: <Columns className="h-3.5 w-3.5" />,
    CALENDAR: <Calendar className="h-3.5 w-3.5" />,
    LIST: <List className="h-3.5 w-3.5" />,
    GALLERY: <Table2 className="h-3.5 w-3.5" />,
};

/** Quanto tempo fica o aviso de que o próximo card foi criado. */
const REPEAT_NOTICE = 8_000;

interface DatabasePageProps {
    db: DatabaseData;
    canEdit: boolean;
    /** Só o proprietário do workspace tira cards do resumo semanal por e-mail. */
    isOwner?: boolean;
    comments: CommentsPanelProps;
}

export function DatabasePage({ db: initial, canEdit, isOwner = false, comments }: DatabasePageProps) {
    const router = useRouter();
    const db = useDatabase(initial, comments.members);
    const filter = useFilters(db);
    const [activeViewId, setActiveViewId] = useState(initial.views[0]?.id ?? "");

    const [importing, setImporting] = useState(false);
    const closeImport = useCallback(() => setImporting(false), []);
    const [automating, setAutomating] = useState(false);
    const [reporting, setReporting] = useState(false);
    const closeReport = useCallback(() => setReporting(false), []);
    const closeAutomations = useCallback(() => setAutomating(false), []);

    const activeView = db.views.find((v) => v.id === activeViewId) ?? db.views[0];

    // O card aberto fica na URL, para as notificações levarem direto a ele.
    const cardId = useSearchParams().get("card");
    const openRow = db.rows.find((r) => r.id === cardId);
    const openCard = useCallback((id: string) => window.history.replaceState(null, "", `?card=${id}`), []);
    const closeCard = useCallback(() => window.history.replaceState(null, "", window.location.pathname), []);

    const { repeated, clearRepeated } = db;
    useEffect(() => {
        if (!repeated) return;
        const timer = setTimeout(clearRepeated, REPEAT_NOTICE);
        return () => clearTimeout(timer);
    }, [repeated, clearRepeated]);

    async function addView(type: "KANBAN" | "CALENDAR") {
        const view = await db.addView(type);
        if (view) setActiveViewId(view.id);
    }

    return (
        <div className="flex flex-col">
            {/* View tabs */}
            <div className="flex items-center gap-1 border-b border-neutral-200 px-1 dark:border-neutral-800">
                {db.views.map((view) => (
                    <button
                        key={view.id}
                        onClick={() => setActiveViewId(view.id)}
                        className={clsx(
                            "flex items-center gap-1.5 rounded-t px-3 py-2 text-xs font-medium transition-colors",
                            activeView?.id === view.id
                                ? "border-b-2 border-blue-600 text-blue-600"
                                : "text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                        )}
                    >
                        {VIEW_ICONS[view.type]}
                        {view.name}
                    </button>
                ))}
                {canEdit && !db.views.some((v) => v.type === "KANBAN") && (
                    <button
                        onClick={() => addView("KANBAN")}
                        className="flex items-center gap-1 px-2 py-2 text-xs text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        Quadro
                    </button>
                )}
                {canEdit && !db.views.some((v) => v.type === "CALENDAR") && (
                    <button
                        onClick={() => addView("CALENDAR")}
                        className="flex items-center gap-1 px-2 py-2 text-xs text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        Calendário
                    </button>
                )}
                <button
                    onClick={() => setReporting(true)}
                    title="Relatório do quadro"
                    aria-label="Relatório do quadro"
                    className="ml-auto flex shrink-0 items-center gap-1.5 px-2 py-2 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                >
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Relatório</span>
                </button>
                {canEdit && (
                    <button
                        onClick={() => setAutomating(true)}
                        title="Automações do quadro"
                        aria-label="Automações do quadro"
                        className="flex shrink-0 items-center gap-1.5 px-2 py-2 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                    >
                        <Zap className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Automações</span>
                    </button>
                )}
                {canEdit && (
                    <button
                        onClick={() => setImporting(true)}
                        title="Importar planilha CSV"
                        aria-label="Importar planilha CSV"
                        className="flex shrink-0 items-center gap-1.5 px-2 py-2 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                    >
                        <FileUp className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Importar CSV</span>
                    </button>
                )}
            </div>

            {db.failed && (
                <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
                    Uma alteração não foi salva{typeof db.failed === "string" ? `: ${db.failed}` : "."}{" "}
                    <button onClick={() => router.refresh()} className="font-medium underline">
                        Recarregar
                    </button>
                </p>
            )}

            {cardId && !openRow && (
                <p role="status" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    Este card não está mais no quadro. Ele pode estar na Lixeira.{" "}
                    <button onClick={closeCard} className="font-medium underline">
                        Fechar aviso
                    </button>
                </p>
            )}

            <FilterBar db={db} filter={filter} canEdit={canEdit} />

            {!db.complete && (
                <p role="status" className="px-1 pt-2 text-xs text-neutral-400">
                    Carregando todos os cards…
                </p>
            )}
            <div className="pt-2">
                {activeView?.type === "KANBAN" ? (
                    <KanbanView db={db} rows={filter.rows} canEdit={canEdit} onOpenCard={openCard} />
                ) : activeView?.type === "CALENDAR" ? (
                    <BoardCalendarView db={db} rows={filter.rows} canEdit={canEdit} onOpenCard={openCard} />
                ) : (
                    <TableView db={db} rows={filter.rows} canEdit={canEdit} />
                )}
            </div>

            {/* Acima da janela do card, de onde também dá para concluir. */}
            {repeated && (
                <p role="status" className="fixed bottom-4 left-1/2 z-[60] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900 shadow-lg dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200">
                    {"undone" in repeated
                        ? "O próximo card foi desfeito, e este voltou a se repetir."
                        : `Este card se repete: o próximo já foi criado${repeated.due ? `, com prazo em ${formatDate(repeated.due)}` : ""}.`}
                </p>
            )}

            {importing && <ImportDialog db={db} onClose={closeImport} />}
            {automating && <AutomationsDialog db={db} onClose={closeAutomations} />}
            {reporting && <ReportDialog dbId={db.id} onClose={closeReport} />}
            {openRow && <CardDialog key={openRow.id} db={db} row={openRow} canEdit={canEdit} isOwner={isOwner} comments={comments} onClose={closeCard} />}
        </div>
    );
}
