import { z } from "zod";
import type { DbProperty, Person } from "@/types/database";

/**
 * Automações do quadro: "quando isto acontecer com um card, faça aquilo". Este arquivo serve à tela
 * e ao servidor: as formas das regras, como descrevê-las e o que pode estar errado nelas. Quem as
 * executa é lib/run-automations.
 */

const id = z.string().min(1).max(100);

/** O máximo de dias que uma regra de card parado espera. */
export const MAX_STALE_DAYS = 365;

export const triggerSchema = z.discriminatedUnion("type", [
    /** O card entrou numa coluna do quadro (uma opção do primeiro campo de seleção), inclusive ao ser criado nela. */
    z.object({ type: z.literal("ENTERED"), optionId: id }),
    z.object({ type: z.literal("CREATED") }),
    /** O prazo (o primeiro campo de data) passou e o card não está numa coluna de concluídos. */
    z.object({ type: z.literal("OVERDUE") }),
    /** O último item que faltava na checklist do card foi marcado, ou excluído. */
    z.object({ type: z.literal("CHECKLIST_DONE") }),
    /** Um campo de pessoa, que estava vazio, ganhou alguém. */
    z.object({ type: z.literal("ASSIGNED"), propertyId: id }),
    /** Uma caixa foi marcada (ou desmarcada). */
    z.object({ type: z.literal("CHECKED"), propertyId: id, checked: z.boolean() }),
    /** O card está há `days` dias corridos na mesma coluna do quadro. Conferido na rotina diária, uma vez por estadia nela. */
    z.object({ type: z.literal("STALE"), optionId: id, days: z.number().int().min(1).max(MAX_STALE_DAYS) }),
], { error: "Escolha quando a automação age" });

export const actionSchema = z.discriminatedUnion("type", [
    /** Num campo de data. */
    z.object({ type: z.literal("SET_TODAY"), propertyId: id }),
    /** Num campo de data ou de pessoa. */
    z.object({ type: z.literal("CLEAR"), propertyId: id }),
    /** Numa caixa de marcar. */
    z.object({ type: z.literal("CHECK"), propertyId: id, checked: z.boolean() }),
    /** Num campo de seleção. No das colunas, move o card. */
    z.object({ type: z.literal("SET_OPTION"), propertyId: id, optionId: id }),
    /** Acrescenta a pessoa num campo de pessoa. */
    z.object({ type: z.literal("ASSIGN"), propertyId: id, userId: id }),
    /** Avisa no sino (e no celular) quem está nos campos de pessoa do card. */
    z.object({ type: z.literal("NOTIFY") }),
], { error: "Escolha o que a automação faz" });

/** "Só se": o que o card precisa ter para a regra agir. */
export const conditionSchema = z.discriminatedUnion("type", [
    /** A opção escolhida no campo de seleção, ou uma das etiquetas ou pessoas do campo. */
    z.object({ type: z.literal("HAS"), propertyId: id, valueId: id }),
    z.object({ type: z.literal("LACKS"), propertyId: id, valueId: id }),
    z.object({ type: z.literal("EMPTY"), propertyId: id }),
    z.object({ type: z.literal("FILLED"), propertyId: id }),
    z.object({ type: z.literal("CHECKED"), propertyId: id, checked: z.boolean() }),
], { error: "Escolha a condição da automação" });

/** Ações de uma regra, que agem na ordem da lista. */
export const MAX_ACTIONS = 5;
/** Condições de uma regra. Todas precisam valer. */
export const MAX_CONDITIONS = 3;

export const automationSchema = z.object({
    trigger: triggerSchema,
    conditions: z.array(conditionSchema).max(MAX_CONDITIONS).default([]),
    actions: z.array(actionSchema).min(1).max(MAX_ACTIONS),
});

export type AutomationTrigger = z.infer<typeof triggerSchema>;
export type AutomationCondition = z.infer<typeof conditionSchema>;
export type AutomationAction = z.infer<typeof actionSchema>;

export interface Automation {
    id: string;
    trigger: AutomationTrigger;
    conditions: AutomationCondition[];
    actions: AutomationAction[];
    enabled: boolean;
}

/** A regra em si, sem o que é do registro dela. */
export type AutomationRule = Pick<Automation, "trigger" | "conditions" | "actions">;

/** Regras por quadro. Cada mudança de card lê todas, então é um limite de bom senso. */
export const MAX_AUTOMATIONS = 20;

/** Cards que venceram há mais tempo que isto não disparam a regra de prazo: valem os que vencem daqui em diante. */
export const OVERDUE_DAYS = 7;

type Property = Pick<DbProperty, "id" | "name" | "type" | "order" | "config">;

const byOrder = (properties: Property[]) => [...properties].sort((a, b) => a.order - b.order);

/** O campo que forma as colunas do quadro: o primeiro de seleção. */
export const statusProperty = (properties: Property[]) => byOrder(properties).find((p) => p.type === "SELECT");
/** O prazo do card: o primeiro campo de data. */
export const dueProperty = (properties: Property[]) => byOrder(properties).find((p) => p.type === "DATE");

/** O gatilho já diz a coluna em que o card está? */
export const hasColumn = (trigger: AutomationTrigger) => trigger.type === "ENTERED" || trigger.type === "STALE";

/** "1 dia", "5 dias". */
export const daysText = (days: number) => `${days} ${days === 1 ? "dia" : "dias"}`;

const q = (text: string) => `“${text}”`;

/** Que tipo de campo cada gatilho de campo espera. */
export const TRIGGER_FIELD = { ASSIGNED: "PERSON", CHECKED: "CHECKBOX" } as const satisfies Partial<Record<AutomationTrigger["type"], DbProperty["type"]>>;

/** Em que tipos de campo cada ação funciona. */
export const ACTION_TYPES: Record<Exclude<AutomationAction["type"], "NOTIFY">, DbProperty["type"][]> = {
    SET_TODAY: ["DATE"],
    CLEAR: ["DATE", "PERSON"],
    CHECK: ["CHECKBOX"],
    SET_OPTION: ["SELECT"],
    ASSIGN: ["PERSON"],
};

const CHOICES: DbProperty["type"][] = ["SELECT", "MULTI_SELECT", "PERSON"];
const FILLABLE: DbProperty["type"][] = [...CHOICES, "DATE", "TEXT", "NUMBER", "URL", "EMAIL"];

/** Em que tipos de campo cada condição funciona. */
export const CONDITION_TYPES: Record<AutomationCondition["type"], DbProperty["type"][]> = {
    HAS: CHOICES,
    LACKS: CHOICES,
    EMPTY: FILLABLE,
    FILLED: FILLABLE,
    CHECKED: ["CHECKBOX"],
};

/** O que dá para escolher num campo: as opções dele ou, no de pessoa, os membros. */
const choicesOf = <P extends Pick<Person, "id">>(property: Property, people: P[]) =>
    property.type === "PERSON" ? people : (property.config?.options ?? []);

/**
 * A condição vale para este valor do campo? Opção excluída e pessoa que saiu do workspace não contam:
 * um campo que só tem isso está vazio, como a tela o mostra.
 */
export function conditionMet(condition: AutomationCondition, property: Property, value: unknown, people: Pick<Person, "id">[]): boolean {
    if (condition.type === "CHECKED") return (value === true) === condition.checked;

    const filled = CHOICES.includes(property.type)
        ? (Array.isArray(value) ? value : [value]).filter((v) => choicesOf(property, people).some((c) => c.id === v))
        : [value].filter((v) => v !== null && v !== undefined && String(v).trim() !== "");
    switch (condition.type) {
        case "HAS": return filled.includes(condition.valueId);
        case "LACKS": return !filled.includes(condition.valueId);
        case "EMPTY": return filled.length === 0;
        case "FILLED": return filled.length > 0;
    }
}

/** O que está errado na condição para este quadro, ou null. */
function conditionProblem(condition: AutomationCondition, trigger: AutomationTrigger, properties: Property[], people: Pick<Person, "id">[]): string | null {
    const property = properties.find((p) => p.id === condition.propertyId);
    if (!property) return "O campo da condição não existe mais.";
    if (!CONDITION_TYPES[condition.type].includes(property.type)) return `O campo ${q(property.name)} mudou de tipo.`;
    if (hasColumn(trigger) && property.id === statusProperty(properties)?.id)
        return `A regra já espera o card ${trigger.type === "ENTERED" ? "entrar" : "ficar parado"} numa coluna. Escolha outro campo na condição.`;
    // Quem está no campo pode ser condição ("se tiver Bia"); se ele está preenchido, o gatilho já diz.
    const known = trigger.type === "CHECKED" || (trigger.type === "ASSIGNED" && (condition.type === "EMPTY" || condition.type === "FILLED"));
    if (known && property.id === trigger.propertyId)
        return `A regra já espera ${q(property.name)} ser ${trigger.type === "ASSIGNED" ? "preenchido" : trigger.checked ? "marcado" : "desmarcado"}. Escolha outra condição.`;
    if ((condition.type === "HAS" || condition.type === "LACKS") && !choicesOf(property, people).some((c) => c.id === condition.valueId))
        return property.type === "PERSON" ? "A pessoa da condição não está mais no workspace." : "A opção da condição não existe mais.";
    return null;
}

/** As duas condições, no mesmo campo, nunca valem juntas? */
function exclusive(a: AutomationCondition, b: AutomationCondition, property?: Property): boolean {
    if (a.type === "CHECKED" && b.type === "CHECKED") return a.checked !== b.checked;
    if (a.type === "HAS" && b.type === "HAS") return property?.type === "SELECT" && a.valueId !== b.valueId;
    const pair = (x: AutomationCondition, y: AutomationCondition) =>
        (x.type === "EMPTY" && (y.type === "FILLED" || y.type === "HAS")) || (x.type === "HAS" && y.type === "LACKS" && x.valueId === y.valueId);
    return pair(a, b) || pair(b, a);
}

/** Condições que se contradizem, com as quais a regra nunca agiria. */
function contradiction(conditions: AutomationCondition[], properties: Property[]): string | null {
    for (const [i, a] of conditions.entries()) {
        const property = properties.find((p) => p.id === a.propertyId);
        if (conditions.slice(i + 1).some((b) => b.propertyId === a.propertyId && exclusive(a, b, property)))
            return `As condições de ${q(property?.name ?? "um campo")} nunca valem juntas.`;
    }
    return null;
}

/** O que está errado na ação para este quadro, ou null se ela pode agir. */
function actionProblem(action: AutomationAction, properties: Property[], people: Pick<Person, "id">[]): string | null {
    if (action.type === "NOTIFY") return null;
    const property = properties.find((p) => p.id === action.propertyId);
    if (!property) return "O campo da regra não existe mais.";
    if (!ACTION_TYPES[action.type].includes(property.type)) return `O campo ${q(property.name)} mudou de tipo.`;
    if (action.type === "SET_OPTION" && !property.config?.options?.some((o) => o.id === action.optionId))
        return "A opção da regra não existe mais.";
    if (action.type === "ASSIGN" && !people.some((p) => p.id === action.userId)) return "A pessoa da regra não está mais no workspace.";
    return null;
}

/**
 * Duas ações que se desfariam: mexer duas vezes no mesmo campo (só pôr pessoas diferentes no mesmo
 * campo de pessoa vale) ou avisar duas vezes.
 */
function conflict(actions: AutomationAction[], properties: Property[]): string | null {
    const seen = new Map<string, AutomationAction>();
    for (const action of actions) {
        if (action.type === "NOTIFY") {
            if (seen.has("NOTIFY")) return "A regra já avisa os responsáveis.";
            seen.set("NOTIFY", action);
            continue;
        }
        const before = seen.get(action.propertyId);
        const ok = !before || (before.type === "ASSIGN" && action.type === "ASSIGN" && before.userId !== action.userId);
        if (!ok) return `Duas ações mexem em ${q(properties.find((p) => p.id === action.propertyId)?.name ?? "um campo")}.`;
        seen.set(action.propertyId, action);
    }
    return null;
}

/** O que está errado na regra para este quadro, ou null se ela pode agir. Com qualquer problema, nenhuma das ações age. */
export function automationProblem({ trigger, conditions, actions }: AutomationRule, properties: Property[], people: Pick<Person, "id">[]): string | null {
    if (trigger.type === "ENTERED" || trigger.type === "STALE") {
        const status = statusProperty(properties);
        if (!status) return "O quadro não tem colunas (um campo de seleção).";
        if (!status.config?.options?.some((o) => o.id === trigger.optionId)) return "A coluna da regra não existe mais.";
    }
    if (trigger.type === "ASSIGNED" || trigger.type === "CHECKED") {
        const property = properties.find((p) => p.id === trigger.propertyId);
        if (!property) return "O campo que a regra espera não existe mais.";
        if (property.type !== TRIGGER_FIELD[trigger.type]) return `O campo ${q(property.name)} mudou de tipo.`;
    }
    if (trigger.type === "OVERDUE" && !dueProperty(properties)) return "O quadro não tem prazo (um campo de data).";
    for (const condition of conditions) {
        const problem = conditionProblem(condition, trigger, properties, people);
        if (problem) return problem;
    }
    const never = contradiction(conditions, properties);
    if (never) return never;
    if (actions.length === 0) return "Escolha pelo menos uma ação.";
    for (const action of actions) {
        const problem = actionProblem(action, properties, people);
        if (problem) return problem;
    }
    return conflict(actions, properties);
}

/** "Quando um card entrar em “Feito”". */
export function triggerText(trigger: AutomationTrigger, properties: Property[]) {
    switch (trigger.type) {
        case "ENTERED":
        case "STALE": {
            const option = statusProperty(properties)?.config?.options?.find((o) => o.id === trigger.optionId);
            return `Quando um card ${trigger.type === "ENTERED" ? "entrar" : `ficar ${daysText(trigger.days)}`} em ${q(option?.name ?? "coluna removida")}`;
        }
        case "CREATED":
            return "Quando um card for criado";
        case "OVERDUE":
            return "Quando o prazo de um card vencer";
        case "ASSIGNED":
        case "CHECKED": {
            const name = q(properties.find((p) => p.id === trigger.propertyId)?.name ?? "campo removido");
            return `Quando ${name} for ${trigger.type === "ASSIGNED" ? "preenchido" : trigger.checked ? "marcado" : "desmarcado"}`;
        }
        case "CHECKLIST_DONE":
            return "Quando a checklist de um card ficar toda marcada";
    }
}

/** "“Etiquetas” tiver “Cliente”", para vir depois de "se". */
export function conditionText(condition: AutomationCondition, properties: Property[], people: Pick<Person, "id" | "name">[]) {
    const property = properties.find((p) => p.id === condition.propertyId);
    const name = q(property?.name ?? "campo removido");
    switch (condition.type) {
        case "HAS":
        case "LACKS": {
            const person = property?.type === "PERSON";
            const choice = property && (person ? people : (property.config?.options ?? [])).find((c) => c.id === condition.valueId)?.name;
            const verb = property?.type === "SELECT" ? "for" : "tiver";
            return `${name} ${condition.type === "LACKS" ? "não " : ""}${verb} ${person ? (choice ?? "pessoa removida") : q(choice ?? "opção removida")}`;
        }
        case "EMPTY":
            return `${name} estiver vazio`;
        case "FILLED":
            return `${name} estiver preenchido`;
        case "CHECKED":
            return `${name} estiver ${condition.checked ? "marcado" : "desmarcado"}`;
    }
}

/** "preencher “Concluído em” com a data de hoje". */
export function actionText(action: AutomationAction, properties: Property[], people: Pick<Person, "id" | "name">[]) {
    if (action.type === "NOTIFY") return "avisar os responsáveis";
    const property = properties.find((p) => p.id === action.propertyId);
    const name = q(property?.name ?? "campo removido");
    switch (action.type) {
        case "SET_TODAY":
            return `preencher ${name} com a data de hoje`;
        case "CLEAR":
            return property?.type === "PERSON" ? `tirar todos de ${name}` : `limpar ${name}`;
        case "CHECK":
            return `${action.checked ? "marcar" : "desmarcar"} ${name}`;
        case "SET_OPTION": {
            const option = q(property?.config?.options?.find((o) => o.id === action.optionId)?.name ?? "opção removida");
            return property && property.id === statusProperty(properties)?.id ? `mover para ${option}` : `mudar ${name} para ${option}`;
        }
        case "ASSIGN":
            return `pôr ${people.find((p) => p.id === action.userId)?.name ?? "pessoa removida"} em ${name}`;
    }
}

/** "a, b e c". */
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} e ${items.at(-1)}`);

/** A regra inteira, numa frase: "Quando um card entrar em “Feito”, se “Etiquetas” tiver “Cliente”, avisar os responsáveis". */
export function automationText(rule: AutomationRule, properties: Property[], people: Pick<Person, "id" | "name">[]) {
    const conditions = list(rule.conditions.map((c) => conditionText(c, properties, people)));
    const actions = list(rule.actions.map((a) => actionText(a, properties, people)));
    return [triggerText(rule.trigger, properties), ...(conditions ? [`se ${conditions}`] : []), actions].join(", ");
}
