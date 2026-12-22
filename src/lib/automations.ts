import { z } from "zod";
import type { DbProperty, Person } from "@/types/database";

/**
 * Automações do quadro: "quando isto acontecer com um card, faça aquilo". Este arquivo serve à tela
 * e ao servidor: as formas das regras, como descrevê-las e o que pode estar errado nelas. Quem as
 * executa é lib/run-automations.
 */

const id = z.string().min(1).max(100);

export const triggerSchema = z.discriminatedUnion("type", [
    /** O card entrou numa coluna do quadro (uma opção do primeiro campo de seleção), inclusive ao ser criado nela. */
    z.object({ type: z.literal("ENTERED"), optionId: id }),
    z.object({ type: z.literal("CREATED") }),
    /** O prazo (o primeiro campo de data) passou e o card não está numa coluna de concluídos. */
    z.object({ type: z.literal("OVERDUE") }),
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

/** Ações de uma regra, que agem na ordem da lista. */
export const MAX_ACTIONS = 5;

export const automationSchema = z.object({ trigger: triggerSchema, actions: z.array(actionSchema).min(1).max(MAX_ACTIONS) });

export type AutomationTrigger = z.infer<typeof triggerSchema>;
export type AutomationAction = z.infer<typeof actionSchema>;

export interface Automation {
    id: string;
    trigger: AutomationTrigger;
    actions: AutomationAction[];
    enabled: boolean;
}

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

const q = (text: string) => `“${text}”`;

/** Em que tipos de campo cada ação funciona. */
export const ACTION_TYPES: Record<Exclude<AutomationAction["type"], "NOTIFY">, DbProperty["type"][]> = {
    SET_TODAY: ["DATE"],
    CLEAR: ["DATE", "PERSON"],
    CHECK: ["CHECKBOX"],
    SET_OPTION: ["SELECT"],
    ASSIGN: ["PERSON"],
};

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
export function automationProblem(trigger: AutomationTrigger, actions: AutomationAction[], properties: Property[], people: Pick<Person, "id">[]): string | null {
    if (trigger.type === "ENTERED") {
        const status = statusProperty(properties);
        if (!status) return "O quadro não tem colunas (um campo de seleção).";
        if (!status.config?.options?.some((o) => o.id === trigger.optionId)) return "A coluna da regra não existe mais.";
    }
    if (trigger.type === "OVERDUE" && !dueProperty(properties)) return "O quadro não tem prazo (um campo de data).";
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
        case "ENTERED": {
            const option = statusProperty(properties)?.config?.options?.find((o) => o.id === trigger.optionId);
            return `Quando um card entrar em ${q(option?.name ?? "coluna removida")}`;
        }
        case "CREATED":
            return "Quando um card for criado";
        case "OVERDUE":
            return "Quando o prazo de um card vencer";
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

/** A regra inteira, numa frase: "Quando um card entrar em “Feito”, preencher “Concluído em” com a data de hoje e avisar os responsáveis". */
export const automationText = (rule: Pick<Automation, "trigger" | "actions">, properties: Property[], people: Pick<Person, "id" | "name">[]) =>
    `${triggerText(rule.trigger, properties)}, ${list(rule.actions.map((a) => actionText(a, properties, people)))}`;
