import { appLink } from "@/lib/app-url";
import { inBatches } from "@/lib/cron";
import { localDate } from "@/lib/cards";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { openTasks } from "@/lib/tasks";

/** Mais que isso num grupo vira "e mais N", para o e-mail não ficar enorme. */
const MAX_PER_GROUP = 25;
const DAY_MS = 24 * 60 * 60 * 1000;
/** E-mails enviados ao mesmo tempo. Mais que isso, alguns servidores de e-mail começam a recusar. */
const AT_ONCE = 5;
export const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

type Task = Awaited<ReturnType<typeof openTasks>>[number];
type Digest = NonNullable<Awaited<ReturnType<typeof buildDigest>>>;

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Hoje, o último dia coberto pelo resumo (daqui a 6 dias) e o dia da semana de hoje, em Brasília. */
export function digestPeriod() {
    const today = localDate();
    return { today, until: localDate(6), weekday: weekdayOf(today) };
}

/** Meia-noite de hoje em Brasília (UTC-3, sem horário de verão desde 2019). */
const startOfToday = () => new Date(`${localDate()}T03:00:00Z`);

const shortDate = (date: string) => date.split("-").reverse().slice(0, 2).join("/");
const dayLabel = (date: string) => `${WEEKDAYS[weekdayOf(date)]}, ${shortDate(date)}`;

const escape = (text: string) =>
    text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Os cards pendentes da pessoa num workspace, separados para o e-mail, ou null se não há nada.
 * Cards que o proprietário tirou do resumo ficam de fora.
 */
export async function buildDigest(userId: string, workspaceId: string) {
    const { today, until } = digestPeriod();
    const tasks = (await openTasks(userId, workspaceId))
        .filter((t) => !t.hiddenFromDigest)
        .sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));
    const groups = [
        { name: "Atrasados", tasks: tasks.filter((t) => t.due && t.due < today) },
        { name: "Próximos 7 dias", tasks: tasks.filter((t) => t.due && t.due >= today && t.due <= until) },
        { name: "Sem prazo", tasks: tasks.filter((t) => !t.due) },
    ].filter((g) => g.tasks.length > 0);
    return groups.length > 0 ? { groups } : null;
}

function when(task: Task, today: string) {
    if (!task.due) return "";
    if (task.due < today) return `venceu em ${shortDate(task.due)}`;
    if (task.due === today) return "hoje";
    if (task.due === localDate(1)) return "amanhã";
    return dayLabel(task.due);
}

export function digestMail(name: string, workspaceName: string, { groups }: Digest) {
    const { today, until } = digestPeriod();
    const link = (task: Task) => appLink(`/paginas/${task.page.id}?card=${task.id}`);
    const detail = (task: Task) => [task.page.title, when(task, today)].filter(Boolean).join(" · ");
    const count = (group: string) => groups.find((g) => g.name === group)?.tasks.length ?? 0;
    const late = count("Atrasados");
    const next = count("Próximos 7 dias");

    const summary = [
        late && `${late} atrasado${late > 1 ? "s" : ""}`,
        next && `${next} nos próximos 7 dias`,
    ].filter(Boolean).join(", ");
    const subject = `Seus cards em ${workspaceName}${summary ? `: ${summary}` : ""}`;
    const intro = `Estes são os seus cards pendentes no workspace "${workspaceName}" para os próximos 7 dias, de ${shortDate(today)} a ${shortDate(until)}.`;
    const why = `Você recebe este resumo porque o proprietário do workspace "${workspaceName}" escolheu enviá-lo a você.`;
    const urls = { tasks: appLink("/tarefas"), profile: appLink("/perfil") };

    const text = [
        `Olá, ${name}!`,
        "",
        intro,
        ...groups.flatMap((g) => [
            "",
            `${g.name.toUpperCase()} (${g.tasks.length})`,
            ...g.tasks.slice(0, MAX_PER_GROUP).flatMap((t) => [`- ${t.title} (${detail(t)})`, `  ${link(t)}`]),
            ...(g.tasks.length > MAX_PER_GROUP ? [`  e mais ${g.tasks.length - MAX_PER_GROUP}`] : []),
        ]),
        "",
        `Ver tudo em Minhas tarefas: ${urls.tasks}`,
        "",
        `${why} Para não receber mais nenhum resumo, desligue no seu Perfil: ${urls.profile}`,
    ].join("\n");

    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#262626;max-width:560px">
<p>Olá, ${escape(name)}!</p>
<p>${escape(intro)}</p>
${groups.map((g) => `<h3 style="margin:24px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:${g.name === "Atrasados" ? "#dc2626" : "#525252"}">${escape(g.name)} (${g.tasks.length})</h3>
<ul style="margin:0;padding-left:18px">
${g.tasks.slice(0, MAX_PER_GROUP).map((t) => `<li style="margin:0 0 8px"><a href="${escape(link(t))}" style="color:#2563eb;text-decoration:none;font-weight:bold">${escape(t.title)}</a><br><span style="color:#737373;font-size:12px">${escape(detail(t))}</span></li>`).join("\n")}
${g.tasks.length > MAX_PER_GROUP ? `<li style="color:#737373">e mais ${g.tasks.length - MAX_PER_GROUP}</li>` : ""}
</ul>`).join("\n")}
<p style="margin-top:24px"><a href="${escape(urls.tasks)}" style="color:#2563eb">Ver tudo em Minhas tarefas</a></p>
<p style="margin-top:24px;font-size:12px;color:#a3a3a3">${escape(why)} Para não receber mais nenhum resumo, desligue no seu <a href="${escape(urls.profile)}" style="color:#a3a3a3">Perfil</a>.</p>
</div>`;

    return { subject, text, html };
}

/**
 * Roda todo dia: manda o resumo dos workspaces cujo dia escolhido é hoje, para cada membro que o
 * proprietário marcou, que não desligou o resumo no Perfil e que tem cards pendentes.
 * Cada pessoa recebe no máximo um resumo por workspace por semana, mesmo com o disparo repetido
 * ou com o proprietário trocando o dia no meio da semana.
 *
 * Começa depois do membro `after` e, se o tempo da rotina acabar, devolve em `next` de onde continuar.
 */
export async function sendDigests({ after = null as string | null, startedAt = performance.now() } = {}) {
    const { weekday } = digestPeriod();
    const notThisWeek = {
        OR: [{ lastDigestAt: null }, { lastDigestAt: { lt: new Date(startOfToday().getTime() - 6 * DAY_MS) } }],
    };
    const recipients = { receivesDigest: true, workspace: { digestDay: weekday }, user: { weeklyDigest: true }, ...notThisWeek };
    const members = await prisma.workspaceMember.findMany({
        where: { ...recipients, ...(after && { id: { gt: after } }) },
        orderBy: { id: "asc" },
        select: {
            id: true,
            userId: true,
            lastDigestAt: true,
            user: { select: { name: true, email: true } },
            workspace: { select: { id: true, name: true } },
        },
    });

    const result = { sent: 0, nothingToSend: 0, failed: 0 };
    const next = await inBatches(members, AT_ONCE, async (member) => {
        try {
            const digest = await buildDigest(member.userId, member.workspace.id);
            if (!digest) {
                result.nothingToSend++;
                return;
            }
            // Marca antes de enviar: dois disparos ao mesmo tempo não mandam o e-mail duas vezes.
            const claimed = await prisma.workspaceMember.updateMany({
                where: { id: member.id, ...recipients },
                data: { lastDigestAt: new Date() },
            });
            if (claimed.count === 0) return;
            try {
                await sendMail({ to: member.user.email, ...digestMail(member.user.name, member.workspace.name, digest) });
                result.sent++;
            } catch (e) {
                // Desfaz a marca, para um novo disparo hoje tentar de novo.
                await prisma.workspaceMember.update({ where: { id: member.id }, data: { lastDigestAt: member.lastDigestAt } });
                throw e;
            }
        } catch (e) {
            console.error(`Falha ao enviar o resumo do workspace ${member.workspace.id} para ${member.userId}:`, e);
            result.failed++;
        }
    }, startedAt);
    return { ...result, next };
}
