import { readBody } from "@/lib/api";
import { auth } from "@/lib/auth";
import { confirmPassword } from "@/lib/confirm-password";
import { prisma } from "@/lib/prisma";
import { passwordSchema, updateUserSchema } from "@/lib/validations/auth";
import { Prisma } from "@prisma/client";
import bcrypt from "bcrypt";

type Ctx = { params: Promise<{ userId: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const { userId } = await params;
    if (userId !== session.user.id) return Response.json({ error: "Proibido" }, { status: 403 });

    const parsed = await readBody(req, updateUserSchema);
    if (parsed.error) return parsed.error;
    const body = parsed.data;
    const data: Prisma.UserUpdateInput = {};

    if (body.name !== undefined) data.name = body.name;
    if (body.bio !== undefined) data.bio = body.bio ?? null;
    if (body.avatar !== undefined) data.avatar = body.avatar ?? null;
    if (body.avatarColor !== undefined) data.avatarColor = body.avatarColor ?? null;
    if (body.weeklyDigest !== undefined) data.weeklyDigest = body.weeklyDigest;
    if (body.newPassword !== undefined) {
        if (!body.currentPassword) return Response.json({ error: "Senha atual obrigatória" }, { status: 422 });
        const newPassword = passwordSchema.safeParse(body.newPassword);
        if (!newPassword.success) return Response.json({ error: newPassword.error.issues[0].message }, { status: 422 });
        const denied = await confirmPassword(req, userId, body.currentPassword);
        if (denied) return denied;
        data.password = await bcrypt.hash(newPassword.data, 12);
        // Encerra todas as sessões abertas, inclusive esta: a pessoa entra de novo com a senha nova.
        data.sessionVersion = { increment: 1 };
        // As notificações param nos aparelhos e voltam em cada um quando a pessoa entrar nele.
        data.pushSubscriptions = { deleteMany: {} };
    }

    const user = await prisma.user.update({
        where: { id: userId },
        data,
        select: { id: true, name: true, email: true, avatar: true, avatarColor: true, bio: true, weeklyDigest: true },
    });

    return Response.json(user);
}
