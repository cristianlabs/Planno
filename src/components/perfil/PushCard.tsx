"use client";

import { useState, useSyncExternalStore } from "react";
import { clsx } from "clsx";
import { Button } from "@/components/ui/Button";
import { disablePush, enablePush, pushState, testPush, type PushState } from "@/lib/push-client";

const HELP: Partial<Record<PushState, string>> = {
    unsupported: "Este navegador não recebe notificações. Tente no Chrome, no Edge, no Firefox ou no Safari, fora da janela anônima.",
    install: "No iPhone e no iPad, as notificações só funcionam com o Planno na tela de início. No Safari, toque em Compartilhar e em “Adicionar à Tela de Início”. Depois abra o Planno por lá e volte a esta tela.",
    blocked: "As notificações do Planno estão bloqueadas neste aparelho. Libere nos ajustes do navegador ou do celular e recarregue esta tela.",
};

const never = () => () => {};

/** Notificações neste aparelho, no Perfil: ligar, desligar e testar. */
export function PushCard({ userId }: { userId: string }) {
    // A situação só existe no navegador: no servidor, fica em branco.
    const initial = useSyncExternalStore(never, () => pushState(userId), () => null);
    const [changed, setChanged] = useState<PushState | null>(null);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState("");
    const [error, setError] = useState("");
    const state = changed ?? initial;
    const on = state === "on";
    const help = state && HELP[state];

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setNote("");
        setError("");
        try {
            await action();
        } catch (e) {
            // Os erros do próprio navegador vêm em inglês.
            setError(e instanceof DOMException ? "O navegador não conseguiu ligar as notificações. Confira a conexão e tente de novo." : (e as Error).message);
        }
        setBusy(false);
    }

    const toggle = () => run(async () => {
        if (on) {
            await disablePush();
            setChanged("off");
        } else setChanged(await enablePush(userId));
    });

    const test = () => run(async () => {
        await testPush();
        setNote("Enviada. Ela deve aparecer em alguns segundos. Se não aparecer, confira se o modo Não Perturbe está ligado.");
    });

    return (
        <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <h3 className="mb-4 font-semibold text-neutral-800 dark:text-neutral-200">Notificações</h3>
            <div className="flex items-start justify-between gap-4">
                <div>
                    <p id="push-label" className="text-sm font-medium text-neutral-800 dark:text-neutral-200">Notificações neste aparelho</p>
                    <p className="mt-0.5 text-xs text-neutral-500">
                        Receba os avisos do sino mesmo com o Planno fechado: menções, cards atribuídos a você, prazos e lembretes
                        de eventos. Vale só para este aparelho; ligue em cada um que quiser usar.
                    </p>
                </div>
                {!help && (
                    <button
                        role="switch"
                        aria-checked={on}
                        aria-labelledby="push-label"
                        onClick={toggle}
                        disabled={busy || !state}
                        className={clsx(
                            "relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50",
                            on ? "bg-blue-600" : "bg-neutral-300 dark:bg-neutral-700"
                        )}
                    >
                        <span className={clsx("absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform", on ? "translate-x-[22px]" : "translate-x-0.5")} />
                    </button>
                )}
            </div>
            {help && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">{help}</p>}
            {on && <Button variant="outline" size="sm" onClick={test} disabled={busy} className="mt-3">Enviar um teste</Button>}
            {note && <p role="status" className="mt-3 text-sm text-neutral-500">{note}</p>}
            {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
        </div>
    );
}
