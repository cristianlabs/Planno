"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { HomeLink, MessageScreen } from "@/components/ui/MessageScreen";

/** O que o Next passa para cada error.tsx. */
export type ErrorProps = { error: unknown; retry: () => void };

type Props = ErrorProps & {
    fullScreen?: boolean;
    /** Quem abre um link público pode não ter conta: ali o início não serve. */
    showHome?: boolean;
};

/** Conta ao servidor que a tela quebrou. Os erros que vêm dele têm `digest` e já foram avisados lá. */
function report(error: unknown) {
    const { name, message, stack } = error instanceof Error ? error : new Error(String(error));
    // Arquivo do app que não baixou, por falta de conexão ou por uma publicação nova: "Tentar de novo" resolve.
    if (name === "ChunkLoadError") return;
    fetch("/api/errors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.slice(0, 100), message: message.slice(0, 5000), stack: stack?.slice(0, 20_000), path: location.pathname.slice(0, 500) }),
    }).catch(() => {});
}

export function ErrorScreen({ error, retry, fullScreen, showHome = true }: Props) {
    // Erros do servidor chegam com um código, que também sai no log do servidor e no aviso por e-mail.
    const digest = error instanceof Error && "digest" in error ? String(error.digest) : null;

    useEffect(() => {
        console.error(error);
        if (!digest) report(error);
    }, [error, digest]);

    return (
        <div role="alert" className={fullScreen ? undefined : "h-full"}>
            <MessageScreen
                fullScreen={fullScreen}
                title="Algo deu errado"
                text={`Não foi possível abrir esta página. Tente de novo. Se continuar, avise quem cuida do Planno${digest ? ` e informe o código ${digest}` : ""}.`}
            >
                <Button onClick={() => retry()}>Tentar de novo</Button>
                {showHome && <HomeLink />}
            </MessageScreen>
        </div>
    );
}
