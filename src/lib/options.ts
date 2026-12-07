import type { SelectOption } from "@/types/database";
import type { OptionChange } from "@/lib/validations/database";

export const MAX_OPTIONS = 200;

/**
 * Aplica uma mudança à lista de opções. Roda no servidor, sobre a lista do banco, e no navegador,
 * para a tela responder na hora. Mudança numa opção que outra pessoa excluiu não faz nada.
 */
export function applyOptionChange(options: SelectOption[], change: OptionChange): SelectOption[] {
    if (change.action === "add") {
        if (options.length >= MAX_OPTIONS || options.some((o) => o.id === change.option.id)) return options;
        return [...options, change.option];
    }
    if (change.action === "remove") return options.filter((o) => o.id !== change.id);

    const index = options.findIndex((o) => o.id === change.id);
    if (index === -1) return options;
    const { action: _action, id: _id, step = 0, ...fields } = change;
    const option = { ...options[index], ...fields };
    const next = options.filter((_, i) => i !== index);
    const to = Math.min(Math.max(index + step, 0), next.length);
    next.splice(to, 0, option);
    return next;
}
