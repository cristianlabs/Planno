"use client";

import { ErrorScreen, type ErrorProps } from "@/components/ui/ErrorScreen";

/** Erro numa página do app: o menu lateral continua na tela. */
export default function DashboardError(props: ErrorProps) {
    return <ErrorScreen {...props} />;
}
