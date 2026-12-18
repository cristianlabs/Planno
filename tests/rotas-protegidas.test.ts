import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loginAs } from "./helpers";

/**
 * O proxy não confere a sessão nos pedidos à API, para não ir ao banco duas vezes: cada rota confere a
 * sua. Este teste chama, sem ninguém conectado, todos os métodos de todas as rotas.
 */

/** Rotas abertas, cada uma com a própria proteção. */
const OPEN = [
    "auth/[...nextauth]", // o próprio login
    "users", // cadastro
    "password-reset", // pedir e usar o link de nova senha
    "cron/", // conferem o CRON_SECRET
    "public/", // páginas publicadas: o código do link é a permissão
];

const ROOT = path.join(__dirname, "../src/app/api");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function routes(dir = ROOT): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? routes(path.join(dir, e.name)) : e.name === "route.ts" ? [path.relative(ROOT, dir)] : []
    );
}

/** Valor qualquer para cada parâmetro da URL, como `[pageId]`. */
const paramsOf = (route: string) =>
    Object.fromEntries([...route.matchAll(/\[(?:\.\.\.)?(\w+)\]/g)].map(([whole, name]) => [name, whole.startsWith("[...") ? ["x"] : "x"]));

describe("rotas da API sem sessão", () => {
    const all = routes();

    it("encontra as rotas", () => expect(all.length).toBeGreaterThan(40));

    it.each(all.filter((r) => !OPEN.some((o) => r === o || (o.endsWith("/") && r.startsWith(o)))))("%s responde 401", async (route) => {
        loginAs(null);
        const mod: Record<string, unknown> = await import(`../src/app/api/${route}/route`);
        const handlers = METHODS.filter((m) => typeof mod[m] === "function");
        expect(handlers.length).toBeGreaterThan(0);
        for (const method of handlers) {
            const req = new Request(`http://localhost/api/${route}?since=x`, {
                method,
                ...(method !== "GET" && { body: "{}", headers: { "content-type": "application/json" } }),
            });
            const handler = mod[method] as (req: Request, ctx: { params: Promise<unknown> }) => Promise<Response>;
            const res = await handler(req, { params: Promise.resolve(paramsOf(route)) });
            expect(res.status, `${method} /api/${route}`).toBe(401);
        }
    });
});
