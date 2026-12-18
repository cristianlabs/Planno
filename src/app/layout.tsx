import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Providers } from "@/components/Providers";
import "./globals.css";

export const metadata: Metadata = {
    title: "Litto Planno",
    // Aberto pela tela de início do iPhone, como app.
    appleWebApp: { capable: true, title: "Planno", statusBarStyle: "default" },
};

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    // A barra do navegador no celular acompanha o tema claro ou escuro.
    themeColor: [
        { media: "(prefers-color-scheme: light)", color: "#fafafa" },
        { media: "(prefers-color-scheme: dark)", color: "#171717" },
    ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
    // Toda tela é gerada no pedido: o código que libera os scripts muda a cada um (veja proxy.ts).
    await connection();
    return (
        <html lang="pt-BR">
            <body>
                <Providers>{children}</Providers>
            </body>
        </html>
    );
}
