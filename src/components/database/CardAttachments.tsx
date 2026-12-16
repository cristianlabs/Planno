"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, Paperclip, Trash2 } from "lucide-react";
import { attachmentUrl, isImage, uploadFile, type AttachmentInfo } from "@/lib/attachments";
import { Button } from "@/components/ui/Button";

interface CardAttachmentsProps {
    pageId: string;
    rowId: string;
    canEdit: boolean;
    /** Chamado depois de anexar ou remover um arquivo. */
    onChange?: () => void;
}

export function CardAttachments({ pageId, rowId, canEdit, onChange }: CardAttachmentsProps) {
    const [files, setFiles] = useState<AttachmentInfo[]>([]);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        let active = true;
        fetch(`/api/pages/${pageId}/attachments?rowId=${rowId}`)
            .then((res) => (res.ok ? res.json() : Promise.reject()))
            .then((data) => { if (active) setFiles(data); })
            .catch(() => { if (active) setError("Não foi possível carregar os anexos."); });
        return () => { active = false; };
    }, [pageId, rowId]);

    async function add(selected: File[]) {
        setError("");
        setSending(true);
        const errors: string[] = [];
        for (const file of selected) {
            try {
                const saved = await uploadFile(pageId, file, rowId);
                setFiles((prev) => [...prev, saved]);
            } catch (e) {
                errors.push((e as Error).message);
            }
        }
        setError(errors.join(" "));
        setSending(false);
        if (errors.length < selected.length) onChange?.();
    }

    async function remove(file: AttachmentInfo) {
        if (!confirm(`Excluir "${file.name}"? Esta ação não pode ser desfeita.`)) return;
        setError("");
        const res = await fetch(attachmentUrl(file.id), { method: "DELETE" }).catch(() => null);
        if (res?.ok) {
            setFiles((prev) => prev.filter((f) => f.id !== file.id));
            onChange?.();
        }
        else setError("Não foi possível excluir o anexo.");
    }

    if (!canEdit && files.length === 0 && !error) return null;

    return (
        <section aria-label="Anexos" className="mt-6">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                <Paperclip className="h-4 w-4 text-blue-600" />
                Anexos
            </h3>
            <ul className="flex flex-col gap-1">
                {files.map((file) => (
                    <li key={file.id} className="group flex items-center gap-2 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800">
                        <a href={attachmentUrl(file.id)} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-3 p-1.5 text-sm">
                            {isImage(file.mimeType) ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={attachmentUrl(file.id)} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
                            ) : (
                                <FileText className="h-10 w-10 shrink-0 p-2 text-neutral-400" />
                            )}
                            <span className="truncate">{file.name}</span>
                            <span className="shrink-0 text-xs text-neutral-400">{formatSize(file.size)}</span>
                        </a>
                        {canEdit && (
                            <button
                                onClick={() => remove(file)}
                                aria-label={`Excluir ${file.name}`}
                                className="rounded p-1.5 text-neutral-300 opacity-0 hover:text-red-500 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                            >
                                <Trash2 className="h-4 w-4" />
                            </button>
                        )}
                    </li>
                ))}
            </ul>
            {error && <p role="alert" className="mt-2 text-sm text-red-500">{error}</p>}
            {canEdit && (
                <>
                    <input
                        ref={inputRef}
                        type="file"
                        multiple
                        hidden
                        aria-label="Anexar arquivo"
                        onChange={(e) => {
                            add([...(e.target.files ?? [])]);
                            e.target.value = "";
                        }}
                    />
                    <Button variant="outline" size="sm" loading={sending} onClick={() => inputRef.current?.click()} className="mt-2">
                        Anexar arquivo
                    </Button>
                </>
            )}
        </section>
    );
}

function formatSize(bytes: number) {
    const mb = bytes / 1024 / 1024;
    return mb >= 1 ? `${mb.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB` : `${Math.ceil(bytes / 1024)} KB`;
}
