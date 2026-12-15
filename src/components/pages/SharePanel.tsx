"use client";

import { useRef, useState } from "react";
import { Check, Copy, ExternalLink, Globe } from "lucide-react";
import { clsx } from "clsx";
import { Button } from "@/components/ui/Button";
import { Popover } from "@/components/ui/Popover";
import { Tooltip } from "@/components/ui/Tooltip";
import { publicPath } from "@/lib/share";

interface SharePanelProps {
    pageId: string;
    shareToken: string | null;
    onChange: (shareToken: string | null) => void;
}

/** Publicar a página: um link que qualquer pessoa abre para ler, sem entrar no Planno. */
export function SharePanel({ pageId, shareToken, onChange }: SharePanelProps) {
    const anchor = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState(false);
    // Só existe no navegador: o painel abre depois de um clique.
    const url = open && shareToken ? `${window.location.origin}${publicPath(shareToken)}` : "";

    async function send(method: "POST" | "DELETE") {
        setBusy(true);
        const res = await fetch(`/api/pages/${pageId}/share`, { method }).catch(() => null);
        setBusy(false);
        if (!res?.ok) return alert(method === "POST" ? "Não foi possível publicar a página." : "Não foi possível tirar a página do ar.");
        onChange((await res.json()).shareToken);
    }

    function unpublish() {
        if (confirm("Tirar a página do ar? Quem tiver o link não conseguirá mais abrir. Se publicar de novo, o link será outro.")) send("DELETE");
    }

    async function copy() {
        await navigator.clipboard.writeText(url).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    }

    return (
        <>
            <Tooltip content={shareToken ? "Publicada na web" : "Publicar na web"}>
                <Button ref={anchor} variant="ghost" size="sm" onClick={() => setOpen((v) => !v)} aria-label="Publicar na web" aria-expanded={open}>
                    <Globe className={clsx("h-4 w-4", shareToken ? "text-blue-500" : "text-neutral-400")} />
                </Button>
            </Tooltip>
            {open && (
                <Popover anchorRef={anchor} onClose={() => setOpen(false)} className="w-80 p-4">
                    {shareToken ? (
                        <div className="flex flex-col gap-3 text-sm">
                            <p className="font-medium text-neutral-800 dark:text-neutral-100">A página está publicada</p>
                            <p className="text-xs text-neutral-500">
                                Qualquer pessoa com o link lê o texto e a tabela, sem entrar. Comentários, responsáveis e anexos dos cards não aparecem.
                            </p>
                            <div className="flex gap-1">
                                <input
                                    readOnly
                                    value={url}
                                    aria-label="Link público"
                                    onFocus={(e) => e.currentTarget.select()}
                                    className="min-w-0 flex-1 rounded-lg border border-neutral-200 bg-neutral-50 px-2 py-1 text-xs text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
                                />
                                <Button size="sm" variant="ghost" onClick={copy} aria-label="Copiar link">
                                    {copied ? <Check className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
                                </Button>
                                <a href={url} target="_blank" rel="noreferrer" aria-label="Abrir link" className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800">
                                    <ExternalLink className="h-4 w-4" />
                                </a>
                            </div>
                            <button onClick={unpublish} disabled={busy} className="self-start text-xs text-red-500 hover:underline disabled:opacity-50">
                                Tirar do ar
                            </button>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3 text-sm">
                            <p className="font-medium text-neutral-800 dark:text-neutral-100">Publicar na web</p>
                            <p className="text-xs text-neutral-500">
                                Cria um link que qualquer pessoa abre para ler esta página, sem entrar no Planno. Subpáginas não entram. Você pode tirar do ar quando quiser.
                            </p>
                            <Button size="sm" onClick={() => send("POST")} disabled={busy} className="self-start">
                                Publicar
                            </Button>
                        </div>
                    )}
                </Popover>
            )}
        </>
    );
}
