import Link from "next/link";
import { redirect } from "next/navigation";
import { clsx } from "clsx";
import { CheckSquare } from "lucide-react";
import { auth } from "@/lib/auth";
import { cardDueDate, cardStatus, cellValue, isDoneColumn, localDate } from "@/lib/cards";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId } from "@/lib/workspace";
import { SELECT_COLOR_CLASSES, type DbProperty } from "@/types/database";

export const metadata = { title: "Minhas tarefas — Litto Planno" };

export default async function TarefasPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const workspaceId = await getCurrentWorkspaceId(session.user.id);
  if (!workspaceId) redirect("/inicio");

  const rows = await prisma.databaseRow.findMany({
    where: {
      database: { page: { workspaceId, deleted: false, archived: false } },
      values: { some: { property: { type: "PERSON" }, value: { array_contains: [session.user.id] } } },
    },
    include: {
      values: true,
      database: { include: { page: { select: { id: true, title: true } }, properties: { orderBy: { order: "asc" } } } },
    },
    orderBy: [{ databaseId: "asc" }, { order: "asc" }],
  });

  const tasks = rows
    .map((row) => {
      const properties = row.database.properties as DbProperty[];
      const title = cellValue(row, properties.find((p) => p.type === "TITLE")?.id ?? "");
      return {
        id: row.id,
        title: title ? String(title) : "Sem título",
        page: row.database.page,
        status: cardStatus(row, properties),
        due: cardDueDate(row, properties),
      };
    })
    .filter((task) => !task.status || !isDoneColumn(task.status))
    .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));

  const today = localDate();
  const groups = [
    { name: "Atrasadas", tasks: tasks.filter((t) => t.due && t.due < today) },
    { name: "Hoje", tasks: tasks.filter((t) => t.due === today) },
    { name: "Próximas", tasks: tasks.filter((t) => t.due && t.due > today) },
    { name: "Sem prazo", tasks: tasks.filter((t) => !t.due) },
  ].filter((group) => group.tasks.length > 0);

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-8 py-8 sm:py-12">
      <div className="mb-8 flex items-center gap-3">
        <CheckSquare className="h-6 w-6 text-blue-600" />
        <h1 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">Minhas tarefas</h1>
      </div>

      {groups.length === 0 && (
        <p className="text-sm text-neutral-400">
          Nenhuma tarefa pendente. Os cards em que você é responsável aparecem aqui.
        </p>
      )}

      {groups.map((group) => (
        <section key={group.name} className="mb-8">
          <h2
            className={clsx(
              "mb-2 text-sm font-semibold uppercase tracking-wide",
              group.name === "Atrasadas" ? "text-red-600 dark:text-red-400" : "text-neutral-500"
            )}
          >
            {group.name} ({group.tasks.length})
          </h2>
          <ul className="flex flex-col gap-1">
            {group.tasks.map((task) => (
              <li key={task.id}>
                <Link
                  href={`/paginas/${task.page.id}?card=${task.id}`}
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-neutral-800 dark:text-neutral-200">{task.title}</span>
                    <span className="block truncate text-xs text-neutral-400">{task.page.title}</span>
                  </span>
                  {task.status && (
                    <span className={clsx("rounded px-2 py-0.5 text-xs font-medium", SELECT_COLOR_CLASSES[task.status.color] ?? SELECT_COLOR_CLASSES.gray)}>
                      {task.status.name}
                    </span>
                  )}
                  {task.due && <span className="text-xs text-neutral-500">{task.due.split("-").reverse().join("/")}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
