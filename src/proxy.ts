import { auth } from "@/lib/auth";
import { NextResponse } from "next/server";

const PUBLIC_PATHS = [
    "/login", "/cadastro", "/convite", "/recuperar-senha", "/redefinir-senha", "/api/users", "/api/auth", "/api/password-reset",
    // O resumo semanal confere o CRON_SECRET na própria rota.
    "/api/cron",
    // Páginas publicadas: o código do link é a permissão.
    "/p/", "/api/public/",
];

export default auth((req) => {
    const { pathname } = req.nextUrl;
    const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p));
    const isAuthed = !!req.auth?.user;

    if (!isPublic && !isAuthed) {
        // A tela que consulta a API recebe um erro que entende, e não a página de login.
        if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
        return NextResponse.redirect(new URL("/login", req.url));
    }
    if (isAuthed && (pathname === "/login" || pathname === "/cadastro")) {
        return NextResponse.redirect(new URL("/inicio", req.url));
    }

    // Um código novo a cada pedido: o Next marca com ele os próprios scripts, e o navegador recusa
    // qualquer outro, como um script que alguém conseguisse enfiar numa página.
    const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
    const policy = contentSecurityPolicy(nonce);
    const headers = new Headers(req.headers);
    headers.set("x-nonce", nonce);
    headers.set("Content-Security-Policy", policy);
    const response = NextResponse.next({ request: { headers } });
    response.headers.set("Content-Security-Policy", policy);
    return response;
});

/**
 * De onde a página pode carregar cada coisa. Scripts, só os do Planno marcados com o código do pedido.
 * Imagens, só do próprio site: as dos anexos e as geradas na tela.
 */
function contentSecurityPolicy(nonce: string) {
    const dev = process.env.NODE_ENV === "development";
    return [
        "default-src 'self'",
        // Em desenvolvimento, o Next e o React avaliam código para mostrar erros e recarregar a tela.
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' blob: data:",
        "font-src 'self' data:",
        "connect-src 'self'",
        "media-src 'self' blob:",
        "worker-src 'self'",
        "manifest-src 'self'",
        "frame-src 'none'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join("; ");
}

export const config = {
    matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|icon-.*\\.png|manifest.webmanifest|sw.js|.*\\.svg).*)"],
};
