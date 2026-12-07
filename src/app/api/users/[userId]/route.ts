import { auth } from "@/lib/auth";
import { allowAttempt, clearAttempts, clientAddress } from "@/lib/login-attempts";
import { prisma } from "@/lib/prisma";
import { passwordSchema } from "@/lib/validations/auth";
import bcrypt from "bcrypt";

type Ctx = { params: Promise<{ userId: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { userId } = await params;
    if (userId !== session.user.id) return Response.json({ error: "Proibido" }, { status: 403 });

    const body = await req.json();
    const data: Record<string, unknown> = {};

    if (body.name !== undefined) {
        if (!body.name?.trim()) return Response.json({ error: "Nome inválido" }, { status: 422 });
        data.name = body.name.trim();
    }
    if (body.bio !== undefined) data.bio = body.bio ?? null;
    if (body.avatar !== undefined) data.avatar = body.avatar ?? null;
    if (body.newPassword !== undefined) {
        if (!body.currentPassword) return Response.json({ error: "Senha atual obrigatória" }, { status: 422 });
        const newPassword = passwordSchema.safeParse(body.newPassword);
        if (!newPassword.success) return Response.json({ error: newPassword.error.issues[0].message }, { status: 422 });
        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (!user) return Response.json({ error: "Usuário não encontrado" }, { status: 404 });
        const address = clientAddress(req.headers);
        if (!(await allowAttempt(user.email, address)))
            return Response.json({ error: "Muitas tentativas. Aguarde 15 minutos e tente de novo." }, { status: 429 });
        const valid = await bcrypt.compare(body.currentPassword, user.password);
        if (!valid) return Response.json({ error: "Senha atual incorreta" }, { status: 422 });
        await clearAttempts(user.email, address);
        data.password = await bcrypt.hash(newPassword.data, 12);
        // Encerra todas as sessões abertas, inclusive esta: a pessoa entra de novo com a senha nova.
        data.sessionVersion = { increment: 1 };
    }

    const user = await prisma.user.update({
        where: { id: userId },
        data,
        select: { id: true, name: true, email: true, avatar: true, bio: true },
    });

    return Response.json(user);
}
