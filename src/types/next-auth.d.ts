import type { DefaultSession } from "next-auth";

declare module "next-auth" {
    interface Session {
        user: {
            id: string;
            avatarColor: string | null;
        } & DefaultSession["user"];
        /** Sessão deste aparelho, para encerrar as outras e ligar as notificações a ela. */
        sessionId?: string;
    }
}
