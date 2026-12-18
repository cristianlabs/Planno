export type PropertyType = "TITLE" | "TEXT" | "NUMBER" | "SELECT" | "MULTI_SELECT" | "DATE" | "CHECKBOX" | "URL" | "EMAIL" | "PERSON";
export type ViewType = "TABLE" | "KANBAN" | "CALENDAR" | "LIST" | "GALLERY";

export interface SelectOption {
    id: string;
    name: string;
    color: string;
    /** Cards nesta coluna estão concluídos. */
    done?: boolean;
}

export interface PropertyConfig {
    options?: SelectOption[];
}

/** Quem pode ser escolhido num campo do tipo Pessoa. */
export interface Person {
    id: string;
    name: string;
    avatarColor?: string | null;
}

export interface DbProperty {
    id: string;
    name: string;
    type: PropertyType;
    order: number;
    config: PropertyConfig | null;
}

export interface DbValue {
    propertyId: string;
    value: unknown;
}

export interface DbRow {
    id: string;
    order: number;
    /** O proprietário tirou o card do resumo semanal por e-mail. */
    hiddenFromDigest?: boolean;
    /** Repetição do card, como em `CARD_REPEATS`. Vazio: não repete. */
    repeat?: string | null;
    /** Dia do mês que a repetição procura, se o prazo atual caiu num mês mais curto. */
    repeatDay?: number | null;
    values: DbValue[];
    /** Itens da checklist, em ordem. */
    checklist?: ChecklistItem[];
}

export interface ChecklistItem {
    id: string;
    text: string;
    done: boolean;
    order: number;
}

export interface DbView {
    id: string;
    name: string;
    type: ViewType;
    order: number;
    config: unknown;
}

/** O que o quadro filtra. Em cada campo, vazio é "todos". */
export interface FilterCriteria {
    person: string;
    tag: string;
    due: string;
}

/** Filtro salvo com nome, que todos do quadro veem. */
export interface SavedFilter extends FilterCriteria {
    id: string;
    name: string;
}

export interface DatabaseData {
    id: string;
    pageId: string;
    /** Sobe a cada mudança no quadro. */
    version: number;
    properties: DbProperty[];
    rows: DbRow[];
    views: DbView[];
    savedFilters: SavedFilter[];
    /** Só os primeiros cards de um quadro grande: a tela busca o resto ao abrir. */
    partial?: boolean;
}

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
    TITLE: "Título",
    TEXT: "Texto",
    NUMBER: "Número",
    SELECT: "Seleção",
    MULTI_SELECT: "Multi-seleção",
    DATE: "Data",
    CHECKBOX: "Caixa de seleção",
    URL: "URL",
    EMAIL: "E-mail",
    PERSON: "Pessoa",
};

export const SELECT_COLORS = [
    "blue", "green", "red", "yellow", "purple", "pink", "orange", "gray",
] as const;

/** Bolinha da cor da opção, forte o bastante para aparecer sozinha nos temas claro e escuro. */
export const SELECT_DOT_CLASSES: Record<string, string> = {
    blue: "bg-blue-500",
    green: "bg-green-500",
    red: "bg-red-500",
    yellow: "bg-yellow-400",
    purple: "bg-purple-500",
    pink: "bg-pink-500",
    orange: "bg-orange-500",
    gray: "bg-neutral-400",
};

export const SELECT_COLOR_CLASSES: Record<string, string> = {
    blue: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
    green: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",
    red: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
    yellow: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300",
    purple: "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300",
    pink: "bg-pink-100 text-pink-700 dark:bg-pink-900/40 dark:text-pink-300",
    orange: "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300",
    gray: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
};

/** Card na lixeira, como a tela Lixeira mostra. */
export interface TrashedCard {
    id: string;
    databaseId: string;
    title: string;
    deletedAt: string;
    deletedBy: string | null;
    page: { id: string; title: string; icon: string | null };
}
