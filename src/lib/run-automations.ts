import { Prisma } from "@prisma/client";
import {
    automationProblem, automationSchema, automationText, conditionMet, daysText, dueProperty, OVERDUE_DAYS, statusProperty, triggerSchema,
    type AutomationAction, type AutomationTrigger,
} from "@/lib/automations";
import { boardChanged } from "@/lib/board";
import { recordValueChange } from "@/lib/card-history";
import { isDoneColumn, localDate } from "@/lib/cards";
import { prisma } from "@/lib/prisma";
import { sendPush, type CreatedNotification } from "@/lib/push";
import { statusChanged } from "@/lib/repeat-card";
import type { DbProperty } from "@/types/database";

type Tx = Prisma.TransactionClient;

/** O que aconteceu com o card, para as regras que esperam por isso. */
export type AutomationEvent =
    | { type: "CREATED" }
    | { type: "ENTERED"; optionId: string }
    | { type: "OVERDUE"; due: string }
    | { type: "CHECKLIST_DONE" }
    | { type: "STALE"; optionId: string; days: number }
    /** `userIds`: quem entrou no campo, que já recebe o aviso de atribuição. */
    | { type: "ASSIGNED"; propertyId: string; userIds: string[] }
    | { type: "CHECKED"; propertyId: string; checked: boolean };

export interface AutomationResult {
    /** Alguma regra mudou o card: a tela de quem fez a mudança busca de novo. */
    changed: boolean;
    /** Avisos criados, para mandar ao celular depois da transação. */
    notifications: CreatedNotification[];
}

const NONE: AutomationResult = { changed: false, notifications: [] };

const matches = (trigger: AutomationTrigger, event: AutomationEvent) =>
    trigger.type === event.type
    && (!("optionId" in trigger) || ("optionId" in event && event.optionId === trigger.optionId))
    && (!("propertyId" in trigger) || ("propertyId" in event && event.propertyId === trigger.propertyId))
    && (!("checked" in trigger) || ("checked" in event && event.checked === trigger.checked));

const ids = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/** O valor que a ação deixa no campo. */
function nextValue(action: Exclude<AutomationAction, { type: "NOTIFY" }>, property: DbProperty, before: unknown): unknown {
    switch (action.type) {
        case "SET_TODAY": return localDate();
        case "CLEAR": return property.type === "PERSON" ? [] : null;
        case "CHECK": return action.checked;
        case "SET_OPTION": return action.optionId;
        case "ASSIGN": return ids(before).includes(action.userId) ? before : [...ids(before), action.userId];
    }
}

const empty = (value: unknown) => value === null || value === undefined || (Array.isArray(value) && value.length === 0);
const same = (a: unknown, b: unknown) => (empty(a) && empty(b)) || JSON.stringify(a) === JSON.stringify(b);

/** "entrou em “Feito”", "foi criado", "venceu em 03/12": o que disparou o aviso. */
function eventText(event: AutomationEvent, properties: DbProperty[]) {
    const column = "optionId" in event && statusProperty(properties)?.config?.options?.find((o) => o.id === event.optionId)?.name;
    const field = "propertyId" in event && `“${properties.find((p) => p.id === event.propertyId)?.name ?? "um campo"}”`;
    switch (event.type) {
        case "CREATED":
            return "foi criado";
        case "ENTERED":
            return `entrou em “${column || "outra coluna"}”`;
        case "OVERDUE":
            return `venceu em ${event.due.split("-").reverse().slice(0, 2).join("/")}`;
        case "CHECKLIST_DONE":
            return "teve a checklist toda marcada";
        case "ASSIGNED":
            return `teve ${field} preenchido`;
        case "CHECKED":
            return `teve ${field} ${event.checked ? "marcado" : "desmarcado"}`;
        case "STALE":
            return `está há ${daysText(event.days)} em “${column || "uma coluna"}”`;
    }
}

interface RunOptions {
    databaseId: string;
    rowId: string;
    /** Quem fez a mudança que disparou as regras. Não recebe aviso do que ele mesmo fez. Vazio na rotina diária. */
    actorId: string | null;
    events: AutomationEvent[];
    /** Só estas regras (a rotina diária já marcou quais ainda não agiram). */
    only?: string[];
}

/**
 * Roda as regras do quadro que esperam por `events`, na mesma transação da mudança que as disparou e
 * antes do `boardChanged`. As mudanças feitas aqui não disparam outras regras: assim nenhuma
 * combinação delas entra em ciclo. Regras que ficaram inválidas (campo excluído, coluna removida) não agem.
 */
export async function runAutomations(tx: Tx, { databaseId, rowId, actorId, events, only }: RunOptions): Promise<AutomationResult> {
    if (events.length === 0) return NONE;
    const stored = await tx.boardAutomation.findMany({
        where: { databaseId, enabled: true, ...(only && { id: { in: only } }) },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const rules = stored.flatMap((r) => {
        const parsed = automationSchema.safeParse(r);
        const event = parsed.success ? events.find((e) => matches(parsed.data.trigger, e)) : undefined;
        return parsed.success && event ? [{ ...parsed.data, event }] : [];
    });
    if (rules.length === 0) return NONE;

    // Uma consulta de cada vez: dentro da transação, todas usam a mesma conexão.
    const row = await tx.databaseRow.findUnique({ where: { id: rowId, deletedAt: null }, select: { values: { select: { propertyId: true, value: true } } } });
    if (!row) return NONE;
    const db = await tx.database.findUniqueOrThrow({ where: { id: databaseId }, select: { pageId: true, page: { select: { title: true } } } });
    const properties = (await tx.databaseProperty.findMany({ where: { databaseId }, orderBy: { order: "asc" } })) as DbProperty[];
    const members = await tx.workspaceMember.findMany({
        where: { workspace: { pages: { some: { database: { id: databaseId } } } } },
        select: { userId: true, user: { select: { name: true } } },
    });

    const people = members.map((m) => ({ id: m.userId, name: m.user.name }));
    const names = new Map(people.map((p) => [p.id, p.name]));
    const values = new Map<string, unknown>(row.values.map((v) => [v.propertyId, v.value]));
    const titleProperty = properties.find((p) => p.type === "TITLE");
    const title = String((titleProperty && values.get(titleProperty.id)) || "Sem título").slice(0, 200);
    const card = { pageId: db.pageId, rowId, pageTitle: db.page.title };
    const status = statusProperty(properties);

    let changed = false;
    const notify: Prisma.NotificationCreateManyInput[] = [];
    for (const rule of rules) {
        if (automationProblem(rule, properties, people)) continue;
        // Vale o card como está agora, já com o que as regras anteriores da lista mudaram.
        const applies = rule.conditions.every((c) => conditionMet(c, properties.find((p) => p.id === c.propertyId)!, values.get(c.propertyId), people));
        if (!applies) continue;
        const text = automationText(rule, properties, people);
        /** Quem esta regra, ou a mudança que a disparou, pôs no card: já recebe o aviso de atribuição, e não um segundo. */
        const assigned = new Set<string>(rule.event.type === "ASSIGNED" ? rule.event.userIds : []);

        for (const action of rule.actions) {
            if (action.type === "NOTIFY") {
                const to = new Set(properties.filter((p) => p.type === "PERSON").flatMap((p) => ids(values.get(p.id))));
                for (const userId of to) {
                    if (!names.has(userId) || userId === actorId || assigned.has(userId)) continue;
                    notify.push({ userId, type: "AUTOMATION", data: { ...card, body: title, event: eventText(rule.event, properties) } });
                }
                continue;
            }

            const property = properties.find((p) => p.id === action.propertyId)!;
            const before = values.get(property.id) ?? null;
            const after = nextValue(action, property, before);
            if (same(before, after)) continue;

            const value = (after ?? Prisma.DbNull) as Prisma.InputJsonValue;
            await tx.databaseValue.upsert({
                where: { rowId_propertyId: { rowId, propertyId: property.id } },
                create: { rowId, propertyId: property.id, value },
                update: { value },
            });
            values.set(property.id, after);
            changed = true;
            await recordValueChange(tx, rowId, null, property, before, after, names, { automation: text });

            if (action.type === "SET_OPTION" && property.id === status?.id)
                await statusChanged(tx, databaseId, rowId, actorId, property.id, before, after);
            if (action.type === "ASSIGN" && action.userId !== actorId) {
                assigned.add(action.userId);
                notify.push({ userId: action.userId, type: "ASSIGNED", data: { ...card, authorName: "Uma automação", body: title } });
            }
            if (action.type === "CLEAR" && property.type === "PERSON") {
                // Quem saiu do card não precisa mais dos avisos dele, como ao tirar a pessoa à mão.
                const still = new Set(properties.filter((p) => p.type === "PERSON").flatMap((p) => ids(values.get(p.id))));
                await tx.notification.deleteMany({
                    where: {
                        type: { in: ["ASSIGNED", "DUE"] },
                        userId: { in: ids(before).filter((id) => !still.has(id)) },
                        data: { path: ["rowId"], equals: rowId },
                    },
                });
            }
        }
    }

    const notifications = notify.length ? await tx.notification.createManyAndReturn({ data: notify }) : [];
    return { changed, notifications };
}

/**
 * Chame depois de marcar ou excluir um item que faltava, na mesma transação: se a checklist ficou
 * toda marcada, roda as regras que esperam por isso. Trava o card antes de contar: se duas pessoas
 * marcam os dois últimos itens ao mesmo tempo, a segunda espera e vê o da primeira. O gatilho do banco
 * que marca o card como mudado quase sempre já o trava, mas não quando o card estava marcado antes.
 */
export async function runChecklistAutomations(tx: Tx, databaseId: string, rowId: string, actorId: string): Promise<AutomationResult> {
    await tx.$queryRaw`SELECT id FROM database_rows WHERE id = ${rowId} FOR NO KEY UPDATE`;
    const items = await tx.checklistItem.groupBy({ by: ["done"], where: { rowId } });
    if (items.length !== 1 || !items[0].done) return NONE;
    return runAutomations(tx, { databaseId, rowId, actorId, events: [{ type: "CHECKLIST_DONE" }] });
}

/** Cards vistos por chamada da rotina diária, em cada tipo de regra. O que sobrar fica para a próxima. */
const DAILY_BATCH = 300;

/**
 * Roda as regras de prazo vencido: cards com prazo antes de hoje (há até OVERDUE_DAYS dias) que não
 * estão numa coluna de concluídos. Cada regra age uma vez por card e prazo, mesmo com duas rotinas ao
 * mesmo tempo: a primeira a gravar em automation_runs fica com o card.
 */
export async function runOverdueAutomations() {
    const today = localDate();
    const from = localDate(-OVERDUE_DAYS);
    const rules = await prisma.boardAutomation.findMany({
        where: {
            enabled: true,
            trigger: { path: ["type"], equals: "OVERDUE" },
            database: { page: { deleted: false, archived: false } },
        },
        select: { id: true, databaseId: true },
    });
    const boards = Map.groupBy(rules, (r) => r.databaseId);
    const result = { cards: 0, notifications: 0, failed: 0 };

    for (const [databaseId, boardRules] of boards) {
        if (result.cards >= DAILY_BATCH) break;
        const properties = (await prisma.databaseProperty.findMany({ where: { databaseId } })) as DbProperty[];
        const due = dueProperty(properties);
        if (!due) continue;
        const status = statusProperty(properties);
        const done = (status?.config?.options ?? []).filter(isDoneColumn).map((o) => o.id);
        const ruleIds = boardRules.map((r) => r.id);

        const cards = await prisma.$queryRaw<{ id: string; due: string }[]>`
            SELECT r.id, dv.value #>> '{}' AS due
            FROM database_rows r
            JOIN database_values dv ON dv.row_id = r.id AND dv.property_id = ${due.id}
            LEFT JOIN database_values sv ON sv.row_id = r.id AND sv.property_id = ${status?.id ?? ""}
            WHERE r.database_id = ${databaseId} AND r.deleted_at IS NULL
                AND dv.value #>> '{}' >= ${from} AND dv.value #>> '{}' < ${today}
                AND COALESCE(sv.value #>> '{}', '') <> ALL(${done}::text[])
                AND (SELECT count(*) FROM automation_runs ar
                     WHERE ar.row_id = r.id AND ar.due = dv.value #>> '{}' AND ar.automation_id = ANY(${ruleIds}::text[])) < ${ruleIds.length}
            ORDER BY r.id
            LIMIT ${DAILY_BATCH - result.cards}`;

        for (const card of cards) {
            result.cards++;
            try {
                const created = await prisma.$transaction(async (tx) => {
                    const claimed = await tx.automationRun.createManyAndReturn({
                        data: ruleIds.map((automationId) => ({ automationId, rowId: card.id, due: card.due })),
                        skipDuplicates: true,
                    });
                    if (claimed.length === 0) return [];
                    const run = await runAutomations(tx, {
                        databaseId, rowId: card.id, actorId: null,
                        events: [{ type: "OVERDUE", due: card.due }],
                        only: claimed.map((c) => c.automationId),
                    });
                    if (run.changed) await boardChanged(tx, databaseId);
                    return run.notifications;
                });
                await sendPush(created);
                result.notifications += created.length;
            } catch (e) {
                console.error(`Falha nas automações de prazo do card ${card.id}:`, e);
                result.failed++;
            }
        }
    }
    return result;
}

interface StaleRule {
    id: string;
    optionId: string;
    days: number;
}

interface StaleCard {
    id: string;
    optionId: string;
    /** Quando o card entrou na coluna: identifica a estadia em automation_runs. */
    since: string;
    days: number;
    ruleIds: string[];
}

/**
 * Cards que completaram os dias de alguma das regras na coluna dela, e em que ela ainda não agiu
 * nesta estadia. O card está na coluna desde a última mudança de coluna no histórico ou, sem nenhuma,
 * desde que foi criado. Os dias são corridos e contados em Brasília: quem entrou na segunda completa 2 na quarta.
 */
function staleCards(db: Tx, databaseId: string, statusId: string, rules: StaleRule[], limit: number, rowId: string | null = null) {
    return db.$queryRaw<StaleCard[]>`
        SELECT s.id, s.option_id AS "optionId", s.since, s.days, array_agg(rule.id) AS "ruleIds"
        FROM (
            SELECT r.id, sv.value #>> '{}' AS option_id,
                to_char(t.since, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS since,
                ${localDate()}::date - (t.since AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo')::date AS days
            FROM database_rows r
            JOIN database_values sv ON sv.row_id = r.id AND sv.property_id = ${statusId}
            CROSS JOIN LATERAL (
                SELECT COALESCE(max(a.created_at), r.created_at) AS since
                FROM card_activities a
                WHERE a.row_id = r.id AND a.type = 'VALUE' AND a.data ->> 'propertyId' = ${statusId}
            ) t
            WHERE r.database_id = ${databaseId} AND r.deleted_at IS NULL
                AND (${rowId}::text IS NULL OR r.id = ${rowId})
                AND sv.value #>> '{}' = ANY(${rules.map((r) => r.optionId)}::text[])
        ) s
        JOIN unnest(${rules.map((r) => r.id)}::text[], ${rules.map((r) => r.optionId)}::text[], ${rules.map((r) => r.days)}::int[])
            AS rule(id, option_id, days) ON rule.option_id = s.option_id AND rule.days <= s.days
        WHERE NOT EXISTS (SELECT 1 FROM automation_runs ar WHERE ar.automation_id = rule.id AND ar.row_id = s.id AND ar.due = s.since)
        GROUP BY s.id, s.option_id, s.since, s.days
        ORDER BY s.since, s.id
        LIMIT ${limit}`;
}

/**
 * Roda as regras de card parado numa coluna. Cada regra age uma vez por estadia do card na coluna:
 * se ele sair e voltar, a contagem recomeça. Ao contrário do prazo vencido, vale também para quem já
 * estava parado há muito tempo quando a regra foi criada, que é o card que mais precisa dela.
 */
export async function runStaleAutomations() {
    const stored = await prisma.boardAutomation.findMany({
        where: {
            enabled: true,
            trigger: { path: ["type"], equals: "STALE" },
            database: { page: { deleted: false, archived: false } },
        },
        select: { id: true, databaseId: true, trigger: true },
    });
    const rules = stored.flatMap(({ id, databaseId, trigger }) => {
        const parsed = triggerSchema.safeParse(trigger);
        return parsed.success && parsed.data.type === "STALE" ? [{ id, databaseId, optionId: parsed.data.optionId, days: parsed.data.days }] : [];
    });
    const result = { cards: 0, notifications: 0, failed: 0 };

    for (const [databaseId, boardRules] of Map.groupBy(rules, (r) => r.databaseId)) {
        if (result.cards >= DAILY_BATCH) break;
        const status = statusProperty((await prisma.databaseProperty.findMany({ where: { databaseId } })) as DbProperty[]);
        if (!status) continue;

        for (const { id: rowId } of await staleCards(prisma, databaseId, status.id, boardRules, DAILY_BATCH - result.cards)) {
            result.cards++;
            try {
                const created = await prisma.$transaction(async (tx) => {
                    // Confere de novo com o card travado: alguém pode tê-lo movido, ou outra rotina ter agido, desde a busca.
                    await tx.$queryRaw`SELECT id FROM database_rows WHERE id = ${rowId} FOR NO KEY UPDATE`;
                    const [card] = await staleCards(tx, databaseId, status.id, boardRules, 1, rowId);
                    if (!card) return [];
                    await tx.automationRun.createMany({ data: card.ruleIds.map((automationId) => ({ automationId, rowId, due: card.since })) });
                    const run = await runAutomations(tx, {
                        databaseId, rowId, actorId: null,
                        events: [{ type: "STALE", optionId: card.optionId, days: card.days }],
                        only: card.ruleIds,
                    });
                    if (run.changed) await boardChanged(tx, databaseId);
                    return run.notifications;
                });
                await sendPush(created);
                result.notifications += created.length;
            } catch (e) {
                console.error(`Falha nas automações de card parado do card ${rowId}:`, e);
                result.failed++;
            }
        }
    }
    return result;
}
