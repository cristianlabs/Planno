import type { MetadataRoute } from "next";

/** Permite "Adicionar à tela de início" no celular: o Planno abre como um app, sem a barra do navegador. */
export default function manifest(): MetadataRoute.Manifest {
    return {
        name: "Litto Planno",
        short_name: "Planno",
        description: "Páginas, quadros e calendário da equipe.",
        lang: "pt-BR",
        start_url: "/inicio",
        scope: "/",
        display: "standalone",
        background_color: "#0a0a0a",
        theme_color: "#0a0a0a",
        icons: [
            { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
            { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
    };
}
