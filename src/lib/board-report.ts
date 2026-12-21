import { dueProperty, statusProperty } from "@/lib/automations";
import { isDoneColumn, localDate } from "@/lib/cards";
import { prisma } from "@/lib/prisma";
import type { DbProperty } from "@/types/database";

/** Semanas no gráfico de concluídos, contando a atual. */
export const REPORT_WEEKS = 8;
/** O tempo em cada coluna olha as mudanças de status destes últimos dias. */
export const REPORT_DAYS = 90;

const DAY = 86_400_000;

export interface BoardReport {
    /** Cards fora das colunas de concluídos. */
    open: number;
    /** Abertos com prazo antes de hoje. */
    overdue: number;
    /** Cards que foram para uma coluna de concluídos nos últimos 7 dias. */
    doneLast7: number;
    /** Concluídos por semana, da mais antiga para a atual. `start` é a segunda-feira ("2026-12-14"). */
    weeks: { start: string; done: number }[];
    /** Atrasados de cada responsável, do que tem mais para o que tem menos. `id` vazio: sem responsável. */
    overdueByPerson: { id: string | null; name: string; count: number }[];
    /** Quanto tempo, em média, um card fica em cada coluna antes de sair dela. `stays`: quantas saídas foram medidas. */
    timeInColumn: { optionId: string; name: string; averageDays: number | null; stays: number }[];
    /** O quadro não tem colunas (campo de seleção) ou prazo (campo de data). */
    hasColumns: boolean;
    hasDue: boolean;
    /** Os dias que o tempo em cada coluna olha (REPORT_DAYS), para a tela dizer. */
    days: number;
}

/** O dia, em Brasília, de um instante. */
const dayOf = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/** A segunda-feira da semana de um dia ("2026-12-17" → "2026-12-14"). */
export function weekStart(day: string) {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    return date.toISOString().slice(0, 10);
}

interface StatusChange {
    rowId: string;
    at: Date;
    from: string;
    to: string;
}

/**
 * Relatório do quadro: o que está aberto e atrasado agora, quantos cards foram concluídos por semana
 * e quanto tempo eles ficam em cada coluna. O que já passou vem do histórico dos cards, que guarda o
 * nome das colunas como era na hora: uma coluna renomeada só conta com o nome novo dali em diante.
 */
export async function boardReport(databaseId: string, now = new Date()): Promise<BoardReport> {
    const properties = (await prisma.databaseProperty.findMany({ where: { databaseId } })) as DbProperty[];
    const status = statusProperty(properties);
    const due = dueProperty(properties);
    const persons = properties.filter((p) => p.type === "PERSON");
    const options = status?.config?.options ?? [];
    const done = new Set(options.filter(isDoneColumn).map((o) => o.id));
    const doneNames = new Set(options.filter(isDoneColumn).map((o) => o.name));
    const today = localDate();

    const [rows, members] = await Promise.all([
        prisma.databaseRow.findMany({
            where: { databaseId, deletedAt: null },
            select: {
                id: true,
                createdAt: true,
                values: { where: { propertyId: { in: [status?.id, due?.id, ...persons.map((p) => p.id)].filter((id): id is string => !!id) } } },
            },
        }),
        prisma.workspaceMember.findMany({
            where: { workspace: { pages: { some: { database: { id: databaseId } } } } },
            select: { userId: true, user: { select: { name: true } } },
        }),
    ]);
    const names = new Map(members.map((m) => [m.userId, m.user.name]));

    // Agora: abertos, atrasados e de quem são os atrasados.
    let open = 0;
    let overdue = 0;
    const late = new Map<string | null, number>();
    for (const row of rows) {
        const value = (id?: string) => row.values.find((v) => v.propertyId === id)?.value;
        const column = value(status?.id);
        if (typeof column === "string" && done.has(column)) continue;
        open++;
        const date = value(due?.id);
        if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date >= today) continue;
        overdue++;
        const people = new Set(persons.flatMap((p) => {
            const list = value(p.id);
            return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string" && names.has(id)) : [];
        }));
        for (const id of people.size ? people : [null]) late.set(id, (late.get(id) ?? 0) + 1);
    }
    const overdueByPerson = [...late]
        .map(([id, count]) => ({ id, name: id ? names.get(id)! : "Sem responsável", count }))
        .sort((a, b) => b.count - a.count || (a.id === null ? 1 : b.id === null ? -1 : a.name.localeCompare(b.name, "pt-BR")));

    // O passado: as mudanças de status do histórico.
    const firstWeek = new Date(`${weekStart(today)}T00:00:00-03:00`);
    firstWeek.setUTCDate(firstWeek.getUTCDate() - 7 * (REPORT_WEEKS - 1));
    const windowStart = new Date(Math.min(firstWeek.getTime(), now.getTime() - REPORT_DAYS * DAY));
    const activities = status
        ? await prisma.cardActivity.findMany({
            where: { type: "VALUE", createdAt: { gte: windowStart }, row: { databaseId }, data: { path: ["propertyId"], equals: status.id } },
            select: { rowId: true, createdAt: true, data: true },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        })
        : [];
    const changes: StatusChange[] = activities.map((a) => {
        const data = a.data as { from?: string; to?: string };
        return { rowId: a.rowId, at: a.createdAt, from: data.from ?? "", to: data.to ?? "" };
    });

    const completed = changes.filter((c) => doneNames.has(c.to) && !doneNames.has(c.from));
    const weeks = Array.from({ length: REPORT_WEEKS }, (_, i) => {
        const date = new Date(firstWeek.getTime() + i * 7 * DAY);
        return { start: dayOf(date), done: 0 };
    });
    for (const change of completed) {
        const week = weeks.find((w) => w.start === weekStart(dayOf(change.at)));
        if (week) week.done++;
    }
    const doneLast7 = completed.filter((c) => now.getTime() - c.at.getTime() <= 7 * DAY).length;

    // Tempo em cada coluna: de quando o card entrou nela (ou foi criado nela) até sair.
    const created = new Map(rows.map((r) => [r.id, r.createdAt]));
    const missing = [...new Set(changes.map((c) => c.rowId))].filter((id) => !created.has(id));
    if (missing.length) {
        // Cards que estão na lixeira ainda contam o tempo que passaram nas colunas.
        for (const r of await prisma.databaseRow.findMany({ where: { id: { in: missing } }, select: { id: true, createdAt: true } }))
            created.set(r.id, r.createdAt);
    }
    const totals = new Map<string, { days: number; stays: number }>();
    const lastChange = new Map<string, Date>();
    for (const change of changes) {
        const since = lastChange.get(change.rowId) ?? created.get(change.rowId);
        lastChange.set(change.rowId, change.at);
        // Entrou na coluna antes da janela, ou antes do histórico existir: não dá para medir.
        // Uma mudança datada antes da criação do card (relógio errado, dado importado) também não.
        if (!since || since < windowStart || since > change.at || !change.from) continue;
        const total = totals.get(change.from) ?? { days: 0, stays: 0 };
        total.days += (change.at.getTime() - since.getTime()) / DAY;
        total.stays++;
        totals.set(change.from, total);
    }
    const timeInColumn = options
        .filter((o) => !done.has(o.id))
        .map((o) => {
            const total = totals.get(o.name);
            return { optionId: o.id, name: o.name, averageDays: total ? total.days / total.stays : null, stays: total?.stays ?? 0 };
        });

    return { open, overdue, doneLast7, weeks, overdueByPerson, timeInColumn, hasColumns: !!status, hasDue: !!due, days: REPORT_DAYS };
}
