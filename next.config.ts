import type { NextConfig } from "next";

/** Proteções enviadas em todas as respostas do site. */
const securityHeaders = [
    // Nenhum outro site pode exibir o Planno dentro de uma moldura (evita enganar cliques).
    { key: "X-Frame-Options", value: "DENY" },
    {
        key: "Content-Security-Policy",
        value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
    },
    // O navegador não tenta adivinhar o tipo de um arquivo, como um anexo, e executá-lo.
    { key: "X-Content-Type-Options", value: "nosniff" },
    // Links para fora não levam o endereço completo da página de origem.
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Depois do primeiro acesso, o navegador só abre o site por HTTPS.
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
    // Não anuncia que o site usa Next.js.
    poweredByHeader: false,
    async headers() {
        return [{ source: "/:path*", headers: securityHeaders }];
    },
};

export default nextConfig;
