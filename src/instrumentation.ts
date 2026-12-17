import type { Instrumentation } from "next";

/** O Next chama isto em todo erro não tratado do servidor: páginas, rotas da API e o proxy. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
    if (process.env.NEXT_RUNTIME === "nodejs") {
        const { reportError } = await import("@/lib/error-alerts");
        const browser = request.headers["user-agent"];
        await reportError(error, {
            where: context.routePath,
            method: request.method,
            path: request.path,
            browser: Array.isArray(browser) ? browser[0] : browser,
        });
    }
};
