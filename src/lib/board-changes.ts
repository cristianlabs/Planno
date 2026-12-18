import type { DatabaseData, DbRow } from "@/types/database";

/** Só os cards que mudaram desde a versão que a tela tinha (veja GET /api/databases/[dbId]). */
export type BoardChanges = Omit<DatabaseData, "rows" | "id" | "pageId"> & { changed: DbRow[]; removed: string[]; total: number };

/** Os cards da tela com as mudanças aplicadas, na ordem do quadro. */
export function withChanges(rows: DbRow[], changes: BoardChanges) {
    const replaced = new Map(changes.changed.map((r) => [r.id, r]));
    const removed = new Set(changes.removed);
    const kept = rows.filter((r) => !removed.has(r.id) && !replaced.has(r.id));
    return [...kept, ...changes.changed].sort((a, b) => a.order - b.order);
}
