import { after } from "next/server";
import { z } from "zod";
import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { reportError } from "@/lib/error-alerts";

const schema = z.object({
    name: z.string().max(100).default("Error"),
    message: z.string().max(5000).default(""),
    stack: z.string().max(20_000).default(""),
    path: z.string().max(500),
});

/** Uma tela quebrou no navegador de quem está no app. Só quem entrou avisa, para ninguém de fora mandar e-mails por aqui. */
export async function POST(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const body = await readBody(req, schema);
    if (body.error) return body.error;
    const { name, message, stack, path } = body.data;

    const error = Object.assign(new Error(message), { name, stack });
    // Sem o id, o mesmo erro em dois quadros conta como um só.
    const where = path.split(/[?#]/)[0].replace(/^\/(paginas|imprimir)\/.+/, "/$1/[pageId]");
    const browser = req.headers.get("user-agent") ?? undefined;
    after(() => reportError(error, { where, path, browser, inBrowser: true }));
    return Response.json({ ok: true });
}
