"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

interface TemplateDialogProps {
    pageId: string;
    title: string;
    onClose: () => void;
}

/** Salva o quadro da página como modelo, com nome e, se a pessoa quiser, com os cards. */
export function TemplateDialog({ pageId, title, onClose }: TemplateDialogProps) {
    const [name, setName] = useState(title);
    const [withCards, setWithCards] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** Nome que já é de outro modelo: salvar de novo com ele substitui o modelo. */
    const [taken, setTaken] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const replace = taken !== null && taken === name.trim();

    useEffect(() => { inputRef.current?.select(); }, []);
    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape") onClose();
        }
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [onClose]);

    async function submit(e: FormEvent) {
        e.preventDefault();
        setSaving(true);
        setError(null);
        const res = await fetch(`/api/pages/${pageId}/template`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, withCards, replace }),
        }).catch(() => null);
        const body = await res?.json().catch(() => null);
        setSaving(false);
        if (res?.ok) setSaved(true);
        else if (body?.code === "NAME_TAKEN") setTaken(name.trim());
        else setError(body?.error ?? "Não foi possível salvar o modelo. Confira a conexão e tente de novo.");
    }

    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/40 p-4 pt-[10vh] backdrop-blur-sm"
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Salvar como modelo"
                className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-700 dark:bg-neutral-900"
            >
                <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-base font-semibold">Salvar como modelo</h2>
                    <button onClick={onClose} aria-label="Fechar" className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {saved ? (
                    <>
                        <p role="status" className="text-sm">
                            Modelo salvo. Para usar, abra Páginas e clique em <strong className="font-medium">Novo quadro</strong>.
                        </p>
                        <div className="mt-5 flex justify-end"><Button onClick={onClose}>Fechar</Button></div>
                    </>
                ) : (
                    <form onSubmit={submit}>
                        <Input ref={inputRef} label="Nome do modelo" value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} />
                        <label className="mt-4 flex w-fit cursor-pointer items-center gap-2 text-sm">
                            <input type="checkbox" checked={withCards} onChange={(e) => setWithCards(e.target.checked)} className="h-4 w-4 accent-blue-600" />
                            Incluir os cards
                        </label>
                        <p className="mt-2 text-xs text-neutral-500">
                            {withCards
                                ? "Os cards entram sem datas e responsáveis, com as checklists desmarcadas. Comentários e anexos ficam de fora."
                                : "O modelo guarda as colunas, os campos, as visões e os filtros salvos."}
                        </p>
                        {replace && (
                            <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                Já existe um modelo com esse nome. Substitua-o ou escolha outro nome. Os quadros já criados com ele não mudam.
                            </p>
                        )}
                        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">{error}</p>}
                        <div className="mt-5 flex justify-end gap-2">
                            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
                            <Button type="submit" loading={saving} disabled={!name.trim()}>{replace ? "Substituir modelo" : "Salvar modelo"}</Button>
                        </div>
                    </form>
                )}
            </div>
        </div>,
        document.body
    );
}
