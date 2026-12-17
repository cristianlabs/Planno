"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const RETRY_AFTER = 10_000;

/**
 * Lista que vem do servidor e é buscada de novo quando `refresh` muda. `items` é null até a primeira
 * resposta. Se uma busca falha, o que já está na tela continua e ela tenta de novo em seguida.
 */
export function useLiveList<T extends { id: string }>(url: string, refresh = 0) {
    const [items, setItems] = useState<T[] | null>(null);
    const [failed, setFailed] = useState(false);
    const edits = useRef(0);

    useEffect(() => {
        let active = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        async function load() {
            const before = edits.current;
            const data: T[] | null = await fetch(url).then((res) => (res.ok ? res.json() : null)).catch(() => null);
            if (!active) return;
            setFailed(!data);
            if (!data) timer = setTimeout(load, RETRY_AFTER);
            // Algo mudou nesta tela enquanto buscava: a resposta pode estar velha, então busca outra vez.
            else if (edits.current !== before) void load();
            else setItems(data);
        }
        void load();
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [url, refresh]);

    /** Põe na lista o que esta tela acabou de salvar. */
    const add = useCallback((item: T) => {
        edits.current++;
        setItems((prev) => [...(prev ?? []).filter((i) => i.id !== item.id), item]);
    }, []);

    /** Tira da lista o que esta tela acabou de excluir. */
    const remove = useCallback((id: string) => {
        edits.current++;
        setItems((prev) => (prev ?? []).filter((i) => i.id !== id));
    }, []);

    return { items, failed: failed && items === null, add, remove };
}
