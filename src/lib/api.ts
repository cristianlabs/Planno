import { z } from "zod";

// Mensagens dos schemas sem texto próprio, como "esperava um texto", em português.
z.config(z.locales.pt());

const BAD_JSON = Symbol("json inválido");

/** JSON do pedido. Corpo vazio vale como {}; JSON quebrado devolve BAD_JSON. */
async function readJson(req: Request): Promise<unknown> {
    const text = await req.text().catch(() => "");
    if (!text.trim()) return {};
    try {
        return JSON.parse(text);
    } catch {
        return BAD_JSON;
    }
}

const invalid = (error: string) => ({ error: Response.json({ error }, { status: 422 }) });

/**
 * Lê o corpo do pedido e confere com o schema. Dados quebrados ou fora do formato viram
 * 422 com a primeira mensagem, em vez de erro 500.
 */
export async function readBody<T extends z.ZodType>(
    req: Request,
    schema: T
): Promise<{ data: z.output<T>; error?: undefined } | { data?: undefined; error: Response }> {
    const json = await readJson(req);
    if (json === BAD_JSON) return invalid("Dados inválidos");
    const parsed = schema.safeParse(json);
    if (!parsed.success) return invalid(parsed.error.issues[0].message);
    return { data: parsed.data };
}
