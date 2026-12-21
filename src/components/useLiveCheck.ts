"use client";

import { useEffect, useEffectEvent } from "react";
import type { LiveAnswer, LiveQuestion } from "@/lib/live";

/** Todas as verificações da tela andam no mesmo relógio, para as perguntas saírem juntas. */
export const LIVE_TICK = 3_000;
const RETRY_AFTER = 30_000;
const IDLE_AFTER = 5 * 60_000;

/**
 * Quando nada muda, as perguntas se espaçam: até 1 minuto sem mudança, cada parte pergunta no seu
 * ritmo; depois, no mínimo a cada 6 segundos; depois de 3 minutos, a cada 12. Qualquer mudança
 * vista, ou a pessoa voltar à aba, faz voltar ao ritmo normal. Os passos dividem uns aos outros, para
 * as perguntas continuarem saindo juntas num pedido só.
 */
const QUIET_STEPS = [
    { after: 3 * 60_000, beats: 4 },
    { after: 60_000, beats: 2 },
] as const;

/** De quantas em quantas batidas uma parte pergunta, depois de `quietFor` ms sem mudança. */
export function beatsFor(beats: number, quietFor: number) {
    const step = QUIET_STEPS.find((s) => quietFor >= s.after);
    return Math.max(beats, step?.beats ?? 1);
}

interface Watcher {
    /** A cada quantas batidas do relógio. */
    beats: number;
    /** `fresh`: a pessoa voltou à aba ou à internet, então pergunta mesmo se a última falhou. */
    run: (fresh?: boolean) => void;
}

const watchers = new Set<Watcher>();
let beat = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let lastActivity = Date.now();
/** Desde quando nenhuma pergunta voltou "mudou". */
let quietSince = Date.now();
let stopListening: (() => void) | null = null;

/** Aba escondida ou parada há 5 minutos não pergunta, para o banco (Neon) poder hibernar. */
const idle = () => document.hidden || Date.now() - lastActivity > IDLE_AFTER;

function runAll(fresh = false) {
    watchers.forEach((w) => w.run(fresh));
}

function start() {
    quietSince = Date.now();
    timer = setInterval(() => {
        beat++;
        const quietFor = Date.now() - quietSince;
        watchers.forEach((w) => { if (beat % beatsFor(w.beats, quietFor) === 0) w.run(); });
    }, LIVE_TICK);

    function onActivity() {
        const wasIdle = idle();
        lastActivity = Date.now();
        if (!wasIdle) return;
        quietSince = Date.now();
        runAll();
    }
    function onReturn() {
        if (document.hidden) return;
        lastActivity = Date.now();
        quietSince = Date.now();
        runAll(true);
    }
    const events = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    window.addEventListener("focus", onReturn);
    window.addEventListener("online", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    stopListening = () => {
        events.forEach((e) => window.removeEventListener(e, onActivity));
        window.removeEventListener("focus", onReturn);
        window.removeEventListener("online", onReturn);
        document.removeEventListener("visibilitychange", onReturn);
    };
}

function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    stopListening?.();
    stopListening = null;
}

let waiting: { question: LiveQuestion; resolve: (answer: LiveAnswer) => void }[] = [];

/** Manda as perguntas acumuladas num pedido só. */
async function flush() {
    const batch = waiting;
    waiting = [];
    const res = await fetch("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questions: batch.map((b) => b.question) }),
    }).catch(() => null);
    const data: { answers?: LiveAnswer[] } | null = res?.ok ? await res.json().catch(() => null) : null;
    if (data?.answers?.includes(true)) quietSince = Date.now();
    batch.forEach((b, i) => b.resolve(data?.answers?.[i] ?? null));
}

/**
 * Pergunta ao servidor se algo mudou: true, false, ou null se não deu para saber (sem conexão, sem
 * acesso). As perguntas feitas no mesmo instante, por todas as partes da tela, vão num pedido só.
 */
export function ask(question: LiveQuestion): Promise<LiveAnswer> {
    return new Promise((resolve) => {
        if (waiting.length === 0) setTimeout(() => void flush(), 0);
        waiting.push({ question, resolve });
    });
}

/**
 * Chama `check` a cada `every` milissegundos (arredondado para o relógio comum de 3 segundos), para a
 * tela acompanhar o que os outros mudam; sem mudanças há um tempo, as perguntas se espaçam. Aba escondida ou parada há 5 minutos não pergunta; quando a
 * pessoa volta, pergunta na hora. `check` devolve se deu certo: sem conexão ou sem acesso, a próxima
 * demora mais. `isClosed` diz se a tela saiu do ar, ou trocou de `key`, enquanto a resposta não vinha.
 */
export function useLiveCheck(key: string, every: number, check: (isClosed: () => boolean) => Promise<boolean>) {
    const onCheck = useEffectEvent(check);

    useEffect(() => {
        let retryAt = 0;
        let checking = false;
        let closed = false;

        async function run(fresh = false) {
            if (fresh) retryAt = 0;
            if (closed || checking || idle() || Date.now() < retryAt) return;
            checking = true;
            const ok = await onCheck(() => closed);
            checking = false;
            if (!ok) retryAt = Date.now() + RETRY_AFTER;
        }
        const watcher: Watcher = { beats: Math.max(1, Math.round(every / LIVE_TICK)), run: (fresh) => void run(fresh) };
        if (watchers.size === 0) start();
        // Uma parte nova na tela (outra página, um card aberto) volta ao ritmo normal.
        else quietSince = Date.now();
        watchers.add(watcher);
        void run();
        return () => {
            closed = true;
            watchers.delete(watcher);
            if (watchers.size === 0) stop();
        };
    }, [key, every]);
}
