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

export function ErrorScreen({ error, retry, fullScreen, showHome = true }: Props) {
    useEffect(() => {
        console.error(error);
    }, [error]);

    // Erros do servidor chegam com um código, que também sai no log do servidor.
    const digest = error instanceof Error && "digest" in error ? String(error.digest) : null;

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
