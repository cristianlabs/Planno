"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Search, FileText } from "lucide-react";
import { clsx } from "clsx";

interface PageResult {
    id: string;
    title: string;
    icon: string | null;
    updatedAt: string;
}

interface SearchModalProps {
    open: boolean;
    onClose: () => void;
}

export function SearchModal({ open, onClose }: SearchModalProps) {
    const router = useRouter();
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<PageResult[]>([]);
    const [loading, setLoading] = useState(false);
    const [selected, setSelected] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (open) {
            setQuery("");
            setResults([]);
            setSelected(0);
            setTimeout(() => inputRef.current?.focus(), 50);
        }
    }, [open]);

    const search = useCallback(async (q: string) => {
        if (q.length < 2) { setResults([]); return; }
        setLoading(true);
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        if (res.ok) setResults(await res.json());
        setLoading(false);
    }, []);

    function onInput(e: React.ChangeEvent<HTMLInputElement>) {
        const q = e.target.value;
        setQuery(q);
        setSelected(0);
        if (debounce.current) clearTimeout(debounce.current);
        debounce.current = setTimeout(() => search(q), 250);
    }

    function navigate(id: string) {
        router.push(`/paginas/${id}`);
        onClose();
    }

    function onKeyDown(e: React.KeyboardEvent) {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setSelected((s) => Math.min(s + 1, results.length - 1));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSelected((s) => Math.max(s - 1, 0));
        } else if (e.key === "Enter" && results[selected]) {
            navigate(results[selected].id);
        } else if (e.key === "Escape") {
            onClose();
        }
    }

    if (!open) return null;

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[15vh]"
            onClick={onClose}
        >
            {/* backdrop */}
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />

            <div
                className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-700 dark:bg-neutral-900"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Input */}
                <div className="flex items-center gap-3 border-b border-neutral-100 px-4 py-3 dark:border-neutral-800">
                    <Search className="h-5 w-5 shrink-0 text-neutral-400" />
                    <input
                        ref={inputRef}
                        value={query}
                        onChange={onInput}
                        onKeyDown={onKeyDown}
                        placeholder="Buscar páginas…"
                        className="flex-1 bg-transparent text-base text-neutral-900 outline-none placeholder:text-neutral-400 dark:text-neutral-100"
                    />
                    {loading && (
                        <span className="text-xs text-neutral-400">Buscando…</span>
                    )}
                    <kbd className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                        Esc
                    </kbd>
                </div>

                {/* Results */}
                <div className="max-h-80 overflow-y-auto py-1">
                    {results.length === 0 && query.length >= 2 && !loading && (
                        <p className="px-4 py-6 text-center text-sm text-neutral-400">
                            Nenhuma página encontrada para &ldquo;{query}&rdquo;
                        </p>
                    )}
                    {results.length === 0 && query.length < 2 && (
                        <p className="px-4 py-4 text-center text-sm text-neutral-400">
                            Digite pelo menos 2 caracteres para buscar
                        </p>
                    )}
                    {results.map((page, i) => (
                        <button
                            key={page.id}
                            onClick={() => navigate(page.id)}
                            className={clsx(
                                "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
                                i === selected
                                    ? "bg-blue-50 dark:bg-blue-950/50"
                                    : "hover:bg-neutral-50 dark:hover:bg-neutral-800"
                            )}
                        >
                            <span className="text-lg">
                                {page.icon ?? <FileText className="h-4 w-4 text-neutral-400" />}
                            </span>
                            <span className="flex-1 truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                                {page.title || "Sem título"}
                            </span>
                            <span className="text-xs text-neutral-400">
                                {new Date(page.updatedAt).toLocaleDateString("pt-BR")}
                            </span>
                        </button>
                    ))}
                </div>

                {/* Footer hint */}
                <div className="flex items-center gap-3 border-t border-neutral-100 px-4 py-2 dark:border-neutral-800">
                    <span className="text-xs text-neutral-400">
                        <kbd className="mr-1 rounded bg-neutral-100 px-1 py-0.5 text-[10px] dark:bg-neutral-800">↑↓</kbd>
                        navegar
                    </span>
                    <span className="text-xs text-neutral-400">
                        <kbd className="mr-1 rounded bg-neutral-100 px-1 py-0.5 text-[10px] dark:bg-neutral-800">↵</kbd>
                        abrir
                    </span>
                </div>
            </div>
        </div>
    );
}
