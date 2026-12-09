import { appLink } from "@/lib/app-url";
import { localDate } from "@/lib/cards";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { openTasks } from "@/lib/tasks";

/** Mais que isso num grupo vira "e mais N", para o e-mail não ficar enorme. */
const MAX_PER_GROUP = 25;
const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

type Task = Awaited<ReturnType<typeof openTasks>>[number];

/** Segunda e domingo da semana de hoje, no horário de Brasília (datas no formato 2026-12-07). */
export function currentWeek() {
    const today = localDate();
    const sinceMonday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
    return { today, monday: localDate(-sinceMonday), sunday: localDate(6 - sinceMonday) };
}

/** Início da semana atual: segunda à meia-noite em Brasília (UTC-3, sem horário de verão desde 2019). */
const weekStart = () => new Date(`${currentWeek().monday}T03:00:00Z`);

const shortDate = (date: string) => date.split("-").reverse().slice(0, 2).join("/");
const dayLabel = (date: string) => `${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]}, ${shortDate(date)}`;

const escape = (text: string) =>
    text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Os cards da pessoa separados para o e-mail, ou null se ela não tem nada pendente. */
export async function buildDigest(userId: string) {
    const { today, sunday } = currentWeek();
    const tasks = (await openTasks(userId)).sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));
    const groups = [
        { name: "Atrasados", tasks: tasks.filter((t) => t.due && t.due < today) },
        { name: "Esta semana", tasks: tasks.filter((t) => t.due && t.due >= today && t.due <= sunday) },
        { name: "Sem prazo", tasks: tasks.filter((t) => !t.due) },
    ].filter((g) => g.tasks.length > 0);
    if (groups.length === 0) return null;
    // Com cards de mais de um workspace, cada card diz de qual é.
    const manyWorkspaces = new Set(tasks.map((t) => t.page.workspace.name)).size > 1;
    return { groups, manyWorkspaces };
}

function where(task: Task, manyWorkspaces: boolean) {
    return manyWorkspaces ? `${task.page.title} · ${task.page.workspace.name}` : task.page.title;
}

function when(task: Task, today: string) {
    if (!task.due) return "";
    if (task.due < today) return `venceu em ${shortDate(task.due)}`;
    if (task.due === today) return "hoje";
    return dayLabel(task.due);
}

export function digestMail(name: string, digest: NonNullable<Awaited<ReturnType<typeof buildDigest>>>) {
    const { today, monday, sunday } = currentWeek();
    const { groups, manyWorkspaces } = digest;
    const link = (task: Task) => appLink(`/paginas/${task.page.id}?card=${task.id}`);
    const count = (name: string) => groups.find((g) => g.name === name)?.tasks.length ?? 0;

    const summary = [
        count("Atrasados") && `${count("Atrasados")} atrasado${count("Atrasados") > 1 ? "s" : ""}`,
        count("Esta semana") && `${count("Esta semana")} para esta semana`,
    ].filter(Boolean).join(", ");
    const subject = summary ? `Seus cards da semana: ${summary}` : "Seus cards da semana";
    const intro = `Estes são os seus cards pendentes no Litto Planno para a semana de ${shortDate(monday)} a ${shortDate(sunday)}.`;
    const footer = {
        tasks: appLink("/tarefas"),
        profile: appLink("/perfil"),
    };

    const text = [
        `Olá, ${name}!`,
        "",
        intro,
        ...groups.flatMap((g) => [
            "",
            `${g.name.toUpperCase()} (${g.tasks.length})`,
            ...g.tasks.slice(0, MAX_PER_GROUP).flatMap((t) => [
                `- ${t.title} (${[where(t, manyWorkspaces), when(t, today)].filter(Boolean).join(" · ")})`,
                `  ${link(t)}`,
            ]),
            ...(g.tasks.length > MAX_PER_GROUP ? [`  e mais ${g.tasks.length - MAX_PER_GROUP}`] : []),
        ]),
        "",
        `Ver tudo em Minhas tarefas: ${footer.tasks}`,
        "",
        `Para não receber mais este e-mail, desligue o resumo semanal no seu Perfil: ${footer.profile}`,
    ].join("\n");

    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#262626;max-width:560px">
<p>Olá, ${escape(name)}!</p>
<p>${escape(intro)}</p>
${groups.map((g) => `<h3 style="margin:24px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:${g.name === "Atrasados" ? "#dc2626" : "#525252"}">${escape(g.name)} (${g.tasks.length})</h3>
<ul style="margin:0;padding-left:18px">
${g.tasks.slice(0, MAX_PER_GROUP).map((t) => `<li style="margin:0 0 8px"><a href="${escape(link(t))}" style="color:#2563eb;text-decoration:none;font-weight:bold">${escape(t.title)}</a><br><span style="color:#737373;font-size:12px">${escape([where(t, manyWorkspaces), when(t, today)].filter(Boolean).join(" · "))}</span></li>`).join("\n")}
${g.tasks.length > MAX_PER_GROUP ? `<li style="color:#737373">e mais ${g.tasks.length - MAX_PER_GROUP}</li>` : ""}
</ul>`).join("\n")}
<p style="margin-top:24px"><a href="${escape(footer.tasks)}" style="color:#2563eb">Ver tudo em Minhas tarefas</a></p>
<p style="margin-top:24px;font-size:12px;color:#a3a3a3">Para não receber mais este e-mail, desligue o resumo semanal no seu <a href="${escape(footer.profile)}" style="color:#a3a3a3">Perfil</a>.</p>
</div>`;

    return { subject, text, html };
}

/**
 * Manda o resumo da semana para quem tem cards pendentes e não desligou o e-mail.
 * Cada pessoa recebe no máximo um por semana, mesmo que o agendador dispare duas vezes.
 */
export async function sendWeeklyDigests() {
    const notThisWeek = { OR: [{ lastDigestAt: null }, { lastDigestAt: { lt: weekStart() } }] };
    const users = await prisma.user.findMany({
        where: { weeklyDigest: true, ...notThisWeek },
        select: { id: true, name: true, email: true, lastDigestAt: true },
    });

    const result = { sent: 0, nothingToSend: 0, failed: 0 };
    for (const user of users) {
        const digest = await buildDigest(user.id);
        if (!digest) {
            result.nothingToSend++;
            continue;
        }
        // Marca antes de enviar: dois disparos ao mesmo tempo não mandam o e-mail duas vezes.
        const claimed = await prisma.user.updateMany({
            where: { id: user.id, weeklyDigest: true, ...notThisWeek },
            data: { lastDigestAt: new Date() },
        });
        if (claimed.count === 0) continue;
        try {
            await sendMail({ to: user.email, ...digestMail(user.name, digest) });
            result.sent++;
        } catch (e) {
            console.error(`Falha ao enviar o resumo semanal para ${user.id}:`, e);
            // Desfaz a marca, para um novo disparo nesta semana tentar de novo.
            await prisma.user.update({ where: { id: user.id }, data: { lastDigestAt: user.lastDigestAt } });
            result.failed++;
        }
    }
    return result;
}
