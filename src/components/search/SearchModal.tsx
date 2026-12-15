"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, CheckSquare, FileText, MessageSquare, Search } from "lucide-react";
import { clsx } from "clsx";
import type { SearchKind, SearchResult } from "@/lib/search";

const GROUP_LABELS: Record<SearchKind, string> = { page: "Páginas", card: "Cards", event: "Eventos", comment: "Comentários" };
const KIND_ICONS = { card: CheckSquare, event: CalendarDays, comment: MessageSquare } as const;

interface SearchModalProps {
    open: boolean;
    onClose: () => void;
}

export function SearchModal({ open, onClose }: SearchModalProps) {
    const router = useRouter();
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<SearchResult[]>([]);
    const [loading, setLoading] = useState(false);
    const [selected, setSelected] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const latest = useRef("");
    const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Cada vez que abre, a busca começa do zero.
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) {
            setQuery("");
            setResults([]);
            setSelected(0);
        }
    }

    useEffect(() => {
        if (!open) return;
        const timer = setTimeout(() => inputRef.current?.focus(), 50);
        return () => clearTimeout(timer);
    }, [open]);

    const search = useCallback(async (q: string) => {
        latest.current = q;
        if (q.trim().length < 2) { setResults([]); setLoading(false); return; }
        setLoading(true);
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`).catch(() => null);
        const data = res?.ok ? await res.json() : [];
        // Uma busca mais nova já começou: esta resposta não serve mais.
        if (latest.current !== q) return;
        setResults(data);
        setLoading(false);
    }, []);

    function onInput(e: React.ChangeEvent<HTMLInputElement>) {
        const q = e.target.value;
        setQuery(q);
        setSelected(0);
        if (debounce.current) clearTimeout(debounce.current);
        debounce.current = setTimeout(() => search(q), 250);
    }

    function navigate(href: string) {
        router.push(href);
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
            navigate(results[selected].href);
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
                        placeholder="Buscar páginas, cards, eventos e comentários…"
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
                            Nada encontrado para &ldquo;{query}&rdquo;
                        </p>
                    )}
                    {results.length === 0 && query.length < 2 && (
                        <p className="px-4 py-4 text-center text-sm text-neutral-400">
                            Digite pelo menos 2 caracteres para buscar
                        </p>
                    )}
                    {results.map((result, i) => {
                        const Icon = result.kind === "page" ? null : KIND_ICONS[result.kind];
                        const side = result.kind === "card" ? result.board || "Sem título" : result.detail;
                        return (
                            <div key={`${result.kind}:${result.href}:${i}`}>
                                {result.kind !== results[i - 1]?.kind && (
                                    <p className="px-4 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                                        {GROUP_LABELS[result.kind]}
                                    </p>
                                )}
                                <button
                                    ref={(el) => { if (i === selected) el?.scrollIntoView({ block: "nearest" }); }}
                                    onClick={() => navigate(result.href)}
                                    className={clsx(
                                        "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
                                        i === selected
                                            ? "bg-blue-50 dark:bg-blue-950/50"
                                            : "hover:bg-neutral-50 dark:hover:bg-neutral-800"
                                    )}
                                >
                                    <span className="text-lg">
                                        {Icon
                                            ? <Icon className="h-4 w-4 text-neutral-400" />
                                            : result.icon ?? <FileText className="h-4 w-4 text-neutral-400" />}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                                            {result.title}
                                        </span>
                                        {result.snippet && (
                                            <span className="block truncate text-xs text-neutral-500">
                                                {result.snippet.before}
                                                <mark className="rounded bg-yellow-200 text-neutral-900">{result.snippet.match}</mark>
                                                {result.snippet.after}
                                            </span>
                                        )}
                                    </span>
                                    {side && (
                                        <span className="max-w-52 shrink-0 truncate text-xs text-neutral-400">{side}</span>
                                    )}
                                </button>
                            </div>
                        );
                    })}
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
