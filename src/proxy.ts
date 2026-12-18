import { auth } from "@/lib/auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

/** Telas abertas sem entrar. */
const PUBLIC_PATHS = [
    "/login", "/cadastro", "/convite", "/recuperar-senha", "/redefinir-senha",
    // Páginas publicadas: o código do link é a permissão.
    "/p/",
];

const screens = auth((req) => {
    const { pathname } = req.nextUrl;
    const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p));
    const isAuthed = !!req.auth?.user;

    if (!isPublic && !isAuthed) return NextResponse.redirect(new URL("/login", req.url));
    if (isAuthed && (pathname === "/login" || pathname === "/cadastro")) {
        return NextResponse.redirect(new URL("/inicio", req.url));
    }
    return withPolicy(req);
});

/**
 * Pedidos à API não passam pela conferência de sessão aqui: cada rota já confere a sua (um teste
 * garante), e conferir duas vezes dobraria as idas ao banco das telas que se atualizam sozinhas.
 */
export default function proxy(req: NextRequest, event: NextFetchEvent) {
    if (req.nextUrl.pathname.startsWith("/api/")) return withPolicy(req);
    return screens(req, event as never);
}

function withPolicy(req: NextRequest) {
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
}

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
