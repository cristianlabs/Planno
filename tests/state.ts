/** Estado que os mocks de setup.ts leem: quem está logado, e-mails enviados e tarefas do after(). */
export interface TestSession {
    user: { id: string; email: string; name: string };
    sessionId?: string;
}

export interface SentMail {
    to: string;
    subject: string;
    text: string;
    html?: string;
}

/** Notificação entregue a um aparelho. */
export interface SentPush {
    endpoint: string;
    message: { title: string; body: string; url: string; tag: string };
}

export const state = {
    session: null as TestSession | null,
    mails: [] as SentMail[],
    pushes: [] as SentPush[],
    /** Código com que o serviço de notificações recusa cada aparelho. */
    refusedPushes: new Map<string, number>(),
    pending: [] as Promise<unknown>[],
};
