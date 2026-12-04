"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

const alreadyShown = new Set<string>();

/**
 * Ao usar Voltar/Avançar, o Next reaproveita a resposta antiga do servidor. Editar em cima dela
 * sobrescreveria o conteúdo mais novo, então buscamos a página de novo antes de mostrar.
 * Use com `key={renderId}`, para remontar quando a versão atual chegar.
 */
export function FreshPage({ renderId, children }: { renderId: string; children: ReactNode }) {
    const router = useRouter();
    const [stale] = useState(() => alreadyShown.has(renderId));

    useEffect(() => {
        if (stale) router.refresh();
        return () => { alreadyShown.add(renderId); };
    }, [stale, renderId, router]);

    if (stale) return <p className="px-4 sm:px-8 pt-16 text-center text-sm text-neutral-400">Carregando…</p>;
    return children;
}
