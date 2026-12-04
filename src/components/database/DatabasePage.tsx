"use client";

import { useState } from "react";
import { Table2, Columns, Calendar, List } from "lucide-react";
import type { DatabaseData, ViewType } from "@/types/database";
import { TableView } from "./TableView";
import { clsx } from "clsx";

const VIEW_ICONS: Record<ViewType, React.ReactNode> = {
    TABLE: <Table2 className="h-3.5 w-3.5" />,
    KANBAN: <Columns className="h-3.5 w-3.5" />,
    CALENDAR: <Calendar className="h-3.5 w-3.5" />,
    LIST: <List className="h-3.5 w-3.5" />,
    GALLERY: <Table2 className="h-3.5 w-3.5" />,
};

interface DatabasePageProps {
    db: DatabaseData;
    canEdit: boolean;
}

export function DatabasePage({ db, canEdit }: DatabasePageProps) {
    const [activeViewId, setActiveViewId] = useState(db.views[0]?.id ?? "");

    const activeView = db.views.find((v) => v.id === activeViewId) ?? db.views[0];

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
                            activeViewId === view.id
                                ? "border-b-2 border-blue-600 text-blue-600"
                                : "text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                        )}
                    >
                        {VIEW_ICONS[view.type as ViewType]}
                        {view.name}
                    </button>
                ))}
            </div>

            {/* View content */}
            <div className="pt-2">
                {(!activeView || activeView.type === "TABLE") && (
                    <TableView db={db} canEdit={canEdit} />
                )}
                {activeView?.type === "KANBAN" && (
                    <div className="px-4 py-12 text-center text-sm text-neutral-400">
                        Visão Kanban — em breve
                    </div>
                )}
                {activeView?.type === "CALENDAR" && (
                    <div className="px-4 py-12 text-center text-sm text-neutral-400">
                        Visão Calendário — em breve
                    </div>
                )}
            </div>
        </div>
    );
}
