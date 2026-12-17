"use client";

import { useEffect, useEffectEvent } from "react";

const RETRY_AFTER = 30_000;
const IDLE_AFTER = 5 * 60_000;

/**
 * Chama `check` a cada `every` milissegundos, para a tela acompanhar o que os outros mudam. Aba
 * escondida ou parada há 5 minutos não pergunta, para o banco (Neon) poder hibernar; quando a pessoa
 * volta, pergunta na hora. `check` devolve se deu certo: sem conexão ou sem acesso, a próxima demora
 * mais. `isClosed` diz se a tela saiu do ar, ou trocou de `key`, enquanto a resposta não vinha.
 */
export function useLiveCheck(key: string, every: number, check: (isClosed: () => boolean) => Promise<boolean>) {
    const onCheck = useEffectEvent(check);

    useEffect(() => {
        let lastActivity = Date.now();
        let retryAt = 0;
        let checking = false;
        let closed = false;
        const idle = () => document.hidden || Date.now() - lastActivity > IDLE_AFTER;

        async function run() {
            if (checking || idle() || Date.now() < retryAt) return;
            checking = true;
            const ok = await onCheck(() => closed);
            checking = false;
            if (!ok) retryAt = Date.now() + RETRY_AFTER;
        }
        function onActivity() {
            const wasIdle = idle();
            lastActivity = Date.now();
            if (wasIdle) void run();
        }
        function onReturn() {
            if (document.hidden) return;
            lastActivity = Date.now();
            retryAt = 0;
            void run();
        }

        void run();
        const timer = setInterval(() => void run(), every);
        const events = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
        events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
        window.addEventListener("focus", onReturn);
        window.addEventListener("online", onReturn);
        document.addEventListener("visibilitychange", onReturn);
        return () => {
            closed = true;
            clearInterval(timer);
            events.forEach((e) => window.removeEventListener(e, onActivity));
            window.removeEventListener("focus", onReturn);
            window.removeEventListener("online", onReturn);
            document.removeEventListener("visibilitychange", onReturn);
        };
    }, [key, every]);
}
