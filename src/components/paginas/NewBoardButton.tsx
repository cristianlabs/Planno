"use client";

import { useRef, useState } from "react";
import { ChevronDown, Columns, Trash2 } from "lucide-react";
import { Popover } from "@/components/ui/Popover";

export interface TemplateItem {
    id: string;
    name: string;
    icon: string | null;
    cardCount: number;
}

interface NewBoardButtonProps {
    templates: TemplateItem[];
    disabled: boolean;
    /** Cria o quadro padrão, ou um a partir do modelo. */
    onCreate: (templateId?: string) => void;
}

/** "Novo quadro". Se o workspace tem modelos, abre a lista para escolher; sem nenhum, cria direto. */
export function NewBoardButton({ templates: initial, disabled, onCreate }: NewBoardButtonProps) {
    const [templates, setTemplates] = useState(initial);
    const [open, setOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const hasMenu = templates.length > 0;

    function create(templateId?: string) {
        setOpen(false);
        onCreate(templateId);
    }

    async function remove(template: TemplateItem) {
        if (!confirm(`Excluir o modelo "${template.name}"? Os quadros criados com ele não mudam.`)) return;
        const res = await fetch(`/api/templates/${template.id}`, { method: "DELETE" }).catch(() => null);
        // 404: outra pessoa já tinha excluído.
        if (!res?.ok && res?.status !== 404) return alert("Não foi possível excluir o modelo.");
        const rest = templates.filter((t) => t.id !== template.id);
        setTemplates(rest);
        if (rest.length === 0) setOpen(false);
    }

    return (
        <>
            <button
                ref={buttonRef}
                onClick={() => (hasMenu ? setOpen((v) => !v) : create())}
                disabled={disabled}
                aria-expanded={hasMenu ? open : undefined}
                className="flex items-center gap-2 rounded-xl border border-neutral-200 px-4 py-2.5 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
                <Columns className="h-4 w-4" />
                Novo quadro
                {hasMenu && <ChevronDown className="h-3.5 w-3.5 text-neutral-400" />}
            </button>
            {open && (
                <Popover anchorRef={buttonRef} onClose={() => setOpen(false)} className="w-72 py-1">
                    <button onClick={() => create()} className="w-full px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800">
                        <span className="block text-sm">Quadro padrão</span>
                        <span className="block text-xs text-neutral-500">A fazer, Fazendo e Feito</span>
                    </button>
                    <p className="mt-1 border-t border-neutral-100 px-3 pb-1 pt-2 text-xs font-medium text-neutral-500 dark:border-neutral-800">Modelos do workspace</p>
                    <ul>
                        {templates.map((template) => (
                            <li key={template.id} className="flex items-center hover:bg-neutral-100 dark:hover:bg-neutral-800">
                                <button onClick={() => create(template.id)} className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-3 text-left">
                                    <span className="w-5 shrink-0 text-center">{template.icon ?? <Columns className="mx-auto h-4 w-4 text-neutral-400" />}</span>
                                    <span className="min-w-0">
                                        <span className="block truncate text-sm" title={template.name}>{template.name}</span>
                                        {template.cardCount > 0 && (
                                            <span className="block text-xs text-neutral-500">{template.cardCount === 1 ? "Com 1 card" : `Com ${template.cardCount} cards`}</span>
                                        )}
                                    </span>
                                </button>
                                <button
                                    onClick={() => remove(template)}
                                    aria-label={`Excluir o modelo ${template.name}`}
                                    title="Excluir modelo"
                                    className="mx-1 shrink-0 rounded-lg p-2 text-neutral-400 hover:text-red-500"
                                >
                                    <Trash2 className="h-4 w-4" />
                                </button>
                            </li>
                        ))}
                    </ul>
                </Popover>
            )}
        </>
    );
}
