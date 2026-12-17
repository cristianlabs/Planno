"use client";

import { useEffect } from "react";
import { refreshPush } from "@/lib/push-client";

/** Mantém em dia a inscrição deste aparelho, se a pessoa ligou as notificações nele. */
export function PushRefresh({ userId }: { userId: string }) {
    useEffect(() => {
        // Se falhar, tenta na próxima vez que o app abrir.
        refreshPush(userId).catch((e) => console.warn("Notificações não atualizadas:", e));
    }, [userId]);
    return null;
}
