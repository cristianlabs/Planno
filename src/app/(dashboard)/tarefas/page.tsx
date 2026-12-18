import Link from "next/link";
import { redirect } from "next/navigation";
import { clsx } from "clsx";
import { CheckSquare } from "lucide-react";
import { auth } from "@/lib/auth";
import { localDate } from "@/lib/cards";
import { openTasks } from "@/lib/tasks";
import { getCurrentWorkspaceId } from "@/lib/workspace";
import { SELECT_COLOR_CLASSES } from "@/types/database";

export const metadata = { title: "Minhas tarefas — Litto Planno" };

/** Tarefas que cada grupo mostra de início, e quantas "Ver mais" acrescenta. */
const PER_PAGE = 50;

/** Quantas mostrar do grupo, pelo endereço (`?atrasadas=100`), para "Ver mais" funcionar sem script. */
function shownOf(value: string | string[] | undefined) {
  const n = Number(typeof value === "string" ? value : NaN);
  return Number.isInteger(n) && n > PER_PAGE ? n : PER_PAGE;
}

export default async function TarefasPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const workspaceId = await getCurrentWorkspaceId(session.user.id);
  if (!workspaceId) redirect("/inicio");

  const tasks = (await openTasks(session.user.id, workspaceId))
    .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));

  const today = localDate();
  const query = await searchParams;
  const groups = [
    { key: "atrasadas", name: "Atrasadas", tasks: tasks.filter((t) => t.due && t.due < today) },
    { key: "hoje", name: "Hoje", tasks: tasks.filter((t) => t.due === today) },
    { key: "proximas", name: "Próximas", tasks: tasks.filter((t) => t.due && t.due > today) },
    { key: "sem-prazo", name: "Sem prazo", tasks: tasks.filter((t) => !t.due) },
  ].filter((group) => group.tasks.length > 0);

  /** Endereço com mais tarefas do grupo, mantendo o quanto os outros já mostram. */
  const moreHref = (key: string, shown: number) => {
    const next = new URLSearchParams();
    for (const g of groups) {
      const n = g.key === key ? shown + PER_PAGE : shownOf(query[g.key]);
      if (n > PER_PAGE) next.set(g.key, String(n));
    }
    return `?${next}`;
  };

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
            {group.tasks.slice(0, shownOf(query[group.key])).map((task) => (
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
          {group.tasks.length > shownOf(query[group.key]) && (
            <Link
              href={moreHref(group.key, shownOf(query[group.key]))}
              scroll={false}
              className="mt-1 inline-block rounded-lg px-3 py-2 text-sm text-blue-600 hover:bg-neutral-100 dark:text-blue-400 dark:hover:bg-neutral-800"
            >
              Ver mais ({group.tasks.length - shownOf(query[group.key])} restantes)
            </Link>
          )}
        </section>
      ))}
    </div>
  );
}
