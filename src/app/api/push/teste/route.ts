import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendToDevice } from "@/lib/push";
import { deviceSchema } from "@/lib/validations/push";

/** Manda uma notificação de teste para o próprio aparelho. */
export async function POST(req: Request) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const body = await readBody(req, deviceSchema);
    if (body.error) return body.error;
    const device = await prisma.pushSubscription.findFirst({ where: { endpoint: body.data.endpoint, userId: session.user.id } });
    if (!device) return Response.json({ error: "As notificações não estão ligadas neste aparelho. Desligue e ligue de novo." }, { status: 404 });

    const sent = await sendToDevice(device, { title: "Tudo certo!", body: "As notificações do Planno chegam neste aparelho.", url: "/perfil", tag: "teste" });
    if (!sent) return Response.json({ error: "O serviço de notificações do navegador recusou o envio. Desligue, ligue de novo e tente outra vez." }, { status: 502 });
    return Response.json({ ok: true });
}
