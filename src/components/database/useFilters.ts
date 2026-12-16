"use client";

import { useState } from "react";
import type { DbRow, FilterCriteria } from "@/types/database";
import { cardDueDate, cardStatus, cellValue, isDoneColumn, localDate } from "@/lib/cards";
import { selectedPeople } from "./CellRenderer";
import type { DatabaseController } from "./useDatabase";

/** Valor usado para "sem responsável" e "sem prazo". */
export const NONE = "none";

const NO_FILTERS: FilterCriteria = { person: "", tag: "", due: "" };

export const sameFilters = (a: FilterCriteria, b: FilterCriteria) => a.person === b.person && a.tag === b.tag && a.due === b.due;

export function useFilters(db: DatabaseController) {
    const [filters, setFilters] = useState(NO_FILTERS);
    // Cards que a pessoa cria com o filtro ligado continuam à vista, mesmo sem combinar com ele.
    // Os que chegam de outras pessoas passam pelo filtro.
    const [known, setKnown] = useState<Set<string>>(new Set());
    const active = Object.values(filters).some(Boolean);

    function change(next: FilterCriteria) {
        setFilters(next);
        setKnown(new Set(db.rows.map((r) => r.id)));
    }

    return {
        filters,
        active,
        rows: active ? db.rows.filter((row) => (db.created.has(row.id) && !known.has(row.id)) || matches(db, row, filters)) : db.rows,
        set: (data: Partial<FilterCriteria>) => change({ ...filters, ...data }),
        clear: () => change(NO_FILTERS),
    };
}

function matches(db: DatabaseController, row: DbRow, { person, tag, due }: FilterCriteria) {
    if (person) {
        const people = db.properties.filter((p) => p.type === "PERSON").flatMap((p) => selectedPeople(db.people, cellValue(row, p.id)));
        if (person === NONE ? people.length > 0 : !people.some((p) => p.id === person)) return false;
    }
    if (tag) {
        const tags = db.properties.filter((p) => p.type === "MULTI_SELECT").flatMap((p) => cellValue(row, p.id) ?? []);
        if (!tags.includes(tag)) return false;
    }
    if (!due) return true;

    const date = cardDueDate(row, db.properties);
    if (due === NONE || !date) return due === NONE && !date;
    if (due === "today") return date === localDate();
    if (due === "week") return date >= localDate() && date <= localDate(6);
    const status = cardStatus(row, db.properties);
    return date < localDate() && !(status && isDoneColumn(status));
}
