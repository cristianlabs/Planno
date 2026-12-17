import { Repeat } from "lucide-react";
import type { DbRow } from "@/types/database";
import { CARD_REPEAT_LABELS, CARD_REPEATS, hasDoneColumn, isCardRepeat, nextDue, type CardRepeat as Every } from "@/lib/card-repeat";
import { cardDueDate, cardStatus, isDoneColumn, localDate } from "@/lib/cards";
import { formatDate } from "./CellRenderer";
import type { DatabaseController } from "./useDatabase";

/** Escolha da repetição, na janela do card, com a explicação do que vai acontecer. */
export function CardRepeat({ db, row, canEdit }: { db: DatabaseController; row: DbRow; canEdit: boolean }) {
    const repeat = isCardRepeat(row.repeat) ? row.repeat : null;
    const status = cardStatus(row, db.properties);
    // Num card já concluído, a repetição está no próximo.
    if (!repeat && (!canEdit || (status && isDoneColumn(status)))) return null;

    const hasDate = db.properties.some((p) => p.type === "DATE");
    const next = repeat && hasDate ? formatDate(nextDue(repeat, cardDueDate(row, db.properties), localDate(), row.repeatDay).due) : null;

    return (
        <div className="mt-3 grid grid-cols-[6rem_1fr] items-start gap-2 sm:grid-cols-[8rem_1fr]">
            <span className="flex items-center gap-1.5 py-1 text-sm text-neutral-500">
                <Repeat className="h-3.5 w-3.5" /> Repetir
            </span>
            <div className="min-w-0">
                {canEdit ? (
                    <select
                        aria-label="Repetir"
                        value={repeat ?? ""}
                        onChange={(e) => db.setRepeat(row.id, (e.target.value || null) as Every | null)}
                        className="w-full rounded-lg border border-neutral-100 bg-transparent px-2 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-800 dark:bg-neutral-900"
                    >
                        <option value="">Não repete</option>
                        {CARD_REPEATS.map((r) => <option key={r} value={r}>{CARD_REPEAT_LABELS[r]}</option>)}
                    </select>
                ) : (
                    <p className="py-1 text-sm">{repeat && CARD_REPEAT_LABELS[repeat]}</p>
                )}
                {repeat && (
                    <p className="mt-1 text-xs text-neutral-500">
                        {!hasDoneColumn(db.properties)
                            ? "Para repetir, marque uma coluna do quadro como concluída, no menu dela."
                            : `Ao concluir, o próximo card é criado${next ? ` com prazo em ${next}` : ""}.`}
                    </p>
                )}
            </div>
        </div>
    );
}
