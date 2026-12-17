"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, MailX, Trash2, UserPlus, X } from "lucide-react";
import type { DbRow } from "@/types/database";
import { CommentsPanel, type CommentsPanelProps } from "@/components/comments/CommentsPanel";
import { CardAttachments } from "./CardAttachments";
import { CardChecklist } from "./CardChecklist";
import { CardHistory } from "./CardHistory";
import { CardRepeat } from "./CardRepeat";
import { CellRenderer } from "./CellRenderer";
import { cellValue } from "@/lib/cards";
import type { DatabaseController } from "./useDatabase";

interface CardDialogProps {
    db: DatabaseController;
    row: DbRow;
    canEdit: boolean;
    isOwner?: boolean;
    comments: CommentsPanelProps;
    onClose: () => void;
}

export function CardDialog({ db, row, canEdit, isOwner = false, comments, onClose }: CardDialogProps) {
    // Conta as mudanças salvas enquanto o card está aberto, para o histórico se atualizar.
    const [changes, setChanges] = useState(0);
    const changed = () => setChanges((n) => n + 1);
    const { onSaved } = db;
    // Só as que vieram do servidor: comentários e anexos não mudam com as edições feitas nesta janela.
    const [updates, setUpdates] = useState(0);
    useEffect(() => onSaved((fromServer) => {
        setChanges((n) => n + 1);
        if (fromServer) setUpdates((n) => n + 1);
    }), [onSaved]);
    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            // Se um campo ou menu já tratou o Esc, a janela continua aberta.
            if (e.key === "Escape" && !e.defaultPrevented) onClose();
        }
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [onClose]);

    function deleteCard() {
        if (!confirm("Mover este card para a lixeira? Dá para restaurar depois.")) return;
        onClose();
        db.deleteRow(row.id);
    }

    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/40 backdrop-blur-sm sm:p-4 sm:pt-[10vh]"
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Detalhes do card"
                className="min-h-full w-full max-w-xl bg-white px-4 pb-8 dark:bg-neutral-900 sm:min-h-0 sm:rounded-2xl sm:border sm:border-neutral-200 sm:p-5 sm:shadow-2xl sm:dark:border-neutral-700"
            >
                <div className="sticky top-0 z-10 -mx-4 mb-3 flex justify-end gap-1 border-b border-neutral-100 bg-white px-2 py-2 dark:border-neutral-800 dark:bg-neutral-900 sm:static sm:mx-0 sm:mb-4 sm:border-0 sm:p-0">
                    {canEdit && (
                        <button onClick={() => db.duplicateRow(row.id)} aria-label="Duplicar card" title="Duplicar card" className="rounded-lg p-2.5 text-neutral-400 sm:p-1.5 hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-800">
                            <Copy className="h-4 w-4" />
                        </button>
                    )}
                    {canEdit && (
                        <button onClick={deleteCard} aria-label="Mover card para a lixeira" title="Mover card para a lixeira" className="rounded-lg p-2.5 text-neutral-400 sm:p-1.5 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/30">
                            <Trash2 className="h-4 w-4" />
                        </button>
                    )}
                    <button onClick={onClose} aria-label="Fechar" className="rounded-lg p-2.5 text-neutral-400 sm:p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="flex flex-col gap-3">
                    {db.properties.map((property) => (
                        <div key={property.id} className="grid grid-cols-[6rem_1fr] sm:grid-cols-[8rem_1fr] items-start gap-2">
                            <span className="truncate py-1 text-sm text-neutral-500">{property.name}</span>
                            <div className="min-w-0 rounded-lg border border-neutral-100 dark:border-neutral-800">
                                <CellRenderer
                                    dbId={db.id}
                                    people={db.people}
                                    property={property}
                                    value={cellValue(row, property.id)}
                                    canEdit={canEdit}
                                    expanded={property.type === "TEXT"}
                                    onChange={(v) => db.setCellValue(row.id, property.id, v)}
                                    onUpdatePropertyConfig={db.updatePropertyConfig}
                                />
                            </div>
                        </div>
                    ))}
                    {canEdit && !db.properties.some((p) => p.type === "PERSON") && (
                        <button
                            onClick={() => db.addProperty("Responsável", "PERSON")}
                            className="flex w-fit items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                            <UserPlus className="h-3.5 w-3.5" />
                            Adicionar responsável
                        </button>
                    )}
                </div>

                <CardRepeat db={db} row={row} canEdit={canEdit} />

                {isOwner ? (
                    <label className="mt-4 flex w-fit cursor-pointer items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
                        <input
                            type="checkbox"
                            checked={!row.hiddenFromDigest}
                            onChange={(e) => db.setHiddenFromDigest(row.id, !e.target.checked)}
                            className="h-4 w-4 accent-blue-600"
                        />
                        Incluir no resumo semanal por e-mail
                    </label>
                ) : row.hiddenFromDigest && (
                    <p className="mt-4 flex items-center gap-1.5 text-xs text-neutral-400">
                        <MailX className="h-3.5 w-3.5" /> Fora do resumo semanal por e-mail
                    </p>
                )}

                <CardChecklist db={db} row={row} canEdit={canEdit} />
                <CardAttachments pageId={comments.pageId} rowId={row.id} canEdit={canEdit} refresh={updates} onChange={changed} />
                <CardHistory dbId={db.id} rowId={row.id} version={changes} />
                <CommentsPanel {...comments} rowId={row.id} refresh={updates} />
            </div>
        </div>,
        document.body
    );
}
