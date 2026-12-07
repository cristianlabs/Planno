/**
 * Endereço público do app, usado nos links enviados por e-mail.
 * Vem da configuração, e não do pedido, para ninguém forjar o link mudando o cabeçalho Host.
 * Ordem: APP_URL, AUTH_URL, o domínio de produção que a Vercel informa sozinha e, só em
 * desenvolvimento, localhost.
 */
export function appUrl(): string {
    const configured = process.env.APP_URL || process.env.AUTH_URL;
    if (configured) return configured.replace(/\/+$/, "");
    const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    if (vercel) return `https://${vercel}`;
    if (process.env.NODE_ENV === "production") {
        console.error("APP_URL não está configurado: os links dos e-mails vão sair com localhost.");
    }
    return "http://localhost:3000";
}

export const appLink = (path: string) => new URL(path, appUrl()).href;
