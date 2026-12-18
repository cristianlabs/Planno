import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { answer, liveSchema } from "@/lib/live";

/**
 * As perguntas "mudou algo?" de uma tela aberta, todas num pedido só. Responde `{ answers }`, na
 * ordem das perguntas: true se mudou, false se não, null se não existe ou a pessoa não tem acesso.
 */
export async function POST(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const body = await readBody(req, liveSchema);
    if (body.error) return body.error;
    return Response.json({ answers: await answer(session.user.id, body.data.questions) });
}
