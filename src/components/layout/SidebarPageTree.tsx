"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, FileText, Plus } from "lucide-react";
import { clsx } from "clsx";
import { useShallow } from "zustand/shallow";
import { usePagesStore, type PageItem } from "@/stores/pages";

interface PageNodeProps {
    page: PageItem;
    depth: number;
    onNewPage: (parentId: string) => void;
}

function PageNode({ page, depth, onNewPage }: PageNodeProps) {
    const [open, setOpen] = useState(false);
    const pathname = usePathname();

    const children = usePagesStore(
        useShallow((s) => s.pages.filter((p) => p.parentId === page.id && !p.archived && !p.deleted))
    );
    const hasChildren = page._count.children > 0 || children.length > 0;
    const active = pathname === `/paginas/${page.id}`;

    return (
        <div>
            <div
                className={clsx(
                    "group flex items-center gap-1 rounded-md px-2 py-1 text-sm transition-colors",
                    active
                        ? "bg-neutral-200 text-neutral-900 dark:bg-neutral-700 dark:text-neutral-100"
                        : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
                )}
                style={{ paddingLeft: `${8 + depth * 16}px` }}
            >
                <button
                    onClick={() => setOpen((v) => !v)}
                    className="flex h-4 w-4 shrink-0 items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:h-8 pointer-coarse:w-6 pointer-coarse:opacity-100"
                >
                    {hasChildren ? (
                        <ChevronRight className={clsx("h-3 w-3 transition-transform", open && "rotate-90")} />
                    ) : (
                        <span className="h-3 w-3" />
                    )}
                </button>

                <Link href={`/paginas/${page.id}`} className="flex flex-1 items-center gap-1.5 truncate">
                    {page.icon ? (
                        <span className="text-base leading-none">{page.icon}</span>
                    ) : (
                        <FileText className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                    )}
                    <span className="truncate">{page.title || "Sem título"}</span>
                </Link>

                <button
                    onClick={() => onNewPage(page.id)}
                    className="ml-auto hidden h-4 w-4 items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-100 hover:bg-neutral-200 dark:hover:bg-neutral-700 group-hover:flex pointer-coarse:flex pointer-coarse:h-8 pointer-coarse:w-8 pointer-coarse:opacity-100"
                >
                    <Plus className="h-3 w-3" />
                </button>
            </div>

            {open && children.length > 0 && (
                <div>
                    {children.map((child) => (
                        <PageNode key={child.id} page={child} depth={depth + 1} onNewPage={onNewPage} />
                    ))}
                </div>
            )}
        </div>
    );
}

export function SidebarPageTree({ onNewPage }: { onNewPage: (parentId?: string) => void }) {
    const rootPages = usePagesStore(
        useShallow((s) => s.pages.filter((p) => !p.parentId && !p.archived && !p.deleted))
    );

    if (rootPages.length === 0) {
        return (
            <p className="px-3 py-2 text-xs text-neutral-400">Nenhuma página ainda</p>
        );
    }

    return (
        <div className="flex flex-col gap-0.5">
            {rootPages.map((page) => (
                <PageNode key={page.id} page={page} depth={0} onNewPage={onNewPage} />
            ))}
        </div>
    );
}
