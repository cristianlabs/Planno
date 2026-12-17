import Link from "next/link";
import type { ReactNode } from "react";
import { clsx } from "clsx";
import { Logo } from "@/components/ui/Logo";

type Props = {
    title: string;
    text: string;
    /** Ocupa a tela toda, com a logo. Sem isso, cabe dentro do app, ao lado do menu. */
    fullScreen?: boolean;
    children?: ReactNode;
};

/** Aviso no meio da tela: página não encontrada ou erro. */
export function MessageScreen({ title, text, fullScreen = false, children }: Props) {
    return (
        <div
            className={clsx(
                "flex flex-col items-center justify-center p-6 text-center",
                fullScreen ? "min-h-dvh" : "min-h-full",
            )}
        >
            {fullScreen && <Logo className="mb-8 h-10" />}
            <h1 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">{title}</h1>
            <p className="mt-2 max-w-md text-sm text-neutral-600 dark:text-neutral-400">{text}</p>
            {children && <div className="mt-6 flex flex-wrap items-center justify-center gap-3">{children}</div>}
        </div>
    );
}

export function HomeLink({ primary = false }: { primary?: boolean }) {
    return (
        <Link
            href="/inicio"
            className={clsx(
                "inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                primary
                    ? "bg-blue-600 text-white hover:bg-blue-700"
                    : "border border-neutral-300 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800",
            )}
        >
            Voltar ao início
        </Link>
    );
}
