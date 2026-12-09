/** Estado que os mocks de setup.ts leem: quem está logado, e-mails enviados e tarefas do after(). */
export interface TestSession {
    user: { id: string; email: string; name: string };
}

export interface SentMail {
    to: string;
    subject: string;
    text: string;
    html?: string;
}

export const state = {
    session: null as TestSession | null,
    mails: [] as SentMail[],
    pending: [] as Promise<unknown>[],
};
