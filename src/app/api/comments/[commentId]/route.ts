import { auth } from "@/lib/auth";
import { boardChanged } from "@/lib/board";
import { prisma } from "@/lib/prisma";

type Ctx = { params: Promise<{ commentId: string }> };

export async function DELETE(_req: Request, { params }: Ctx) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });

  const { commentId } = await params;
  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    include: { row: { select: { databaseId: true } }, page: { include: { workspace: { include: { members: { where: { userId: session.user.id } } } } } } },
  });

  if (!comment) return Response.json({ error: "Não encontrado" }, { status: 404 });

  const member = comment.page.workspace.members[0];
  if (!member) return Response.json({ error: "Sem acesso" }, { status: 403 });

  const canDelete = comment.authorId === session.user.id || member.role === "OWNER" || member.role === "ADMIN";
  if (!canDelete) return Response.json({ error: "Sem permissão" }, { status: 403 });

  // A notificação guarda um trecho do comentário, então some junto com ele.
  await prisma.$transaction([
    prisma.notification.deleteMany({ where: { data: { path: ["commentId"], equals: commentId } } }),
    prisma.comment.delete({ where: { id: commentId } }),
    ...(comment.row ? [boardChanged(prisma, comment.row.databaseId)] : []),
  ]);
  return Response.json({ ok: true });
}
