"use client";

import { ErrorScreen, type ErrorProps } from "@/components/ui/ErrorScreen";
import "./globals.css";

/** Último recurso, quando o próprio layout principal falha. Substitui o documento inteiro. */
export default function GlobalError(props: ErrorProps) {
    return (
        <html lang="pt-BR">
            <body>
                <title>Algo deu errado — Litto Planno</title>
                <ErrorScreen {...props} fullScreen />
            </body>
        </html>
    );
}
