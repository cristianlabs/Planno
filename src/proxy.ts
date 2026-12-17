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
        return NextResponse.redirect(new URL("/login", req.url));
    }
    if (isAuthed && (pathname === "/login" || pathname === "/cadastro")) {
        return NextResponse.redirect(new URL("/inicio", req.url));
    }
    return NextResponse.next();
});

export const config = {
    matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|icon-.*\\.png|manifest.webmanifest|sw.js|.*\\.svg).*)"],
};
