"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BarChart3, X } from "lucide-react";
import type { BoardReport } from "@/lib/board-report";

const dayMonth = (day: string) => day.split("-").reverse().slice(0, 2).join("/");
const days = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: n < 10 ? 1 : 0 })} ${n === 1 ? "dia" : "dias"}`;
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;

/** A cor da série: uma só por gráfico, cada um mostra uma medida. */
const BAR = "bg-blue-600 dark:bg-blue-400";

interface ReportDialogProps {
    dbId: string;
    onClose: () => void;
}

/** Relatório do quadro: o que está aberto e atrasado, o ritmo de entregas e onde os cards demoram. */
export function ReportDialog({ dbId, onClose }: ReportDialogProps) {
    const [report, setReport] = useState<BoardReport | null>(null);
    const [error, setError] = useState(false);
    const dialogRef = useRef<HTMLDivElement>(null);

    useEffect(() => { dialogRef.current?.focus(); }, []);
    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape" && !e.defaultPrevented) onClose();
        }
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [onClose]);
    useEffect(() => {
        let stopped = false;
        fetch(`/api/databases/${dbId}/report`)
            .then((r) => (r.ok ? r.json() : Promise.reject()))
            .then((data: BoardReport) => { if (!stopped) setReport(data); })
            .catch(() => { if (!stopped) setError(true); });
        return () => { stopped = true; };
    }, [dbId]);

    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/40 backdrop-blur-sm sm:p-4 sm:pt-[8vh]"
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div
                ref={dialogRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-label="Relatório do quadro"
                className="min-h-full w-full max-w-2xl bg-white p-4 outline-none dark:bg-neutral-900 sm:min-h-0 sm:rounded-2xl sm:border sm:border-neutral-200 sm:p-5 sm:shadow-2xl sm:dark:border-neutral-700"
            >
                <div className="mb-4 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-base font-semibold"><BarChart3 className="h-4 w-4 text-blue-600" />Relatório do quadro</h2>
                    <button onClick={onClose} aria-label="Fechar" className="rounded-lg p-2.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 sm:p-1.5">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {error && <p role="alert" className="text-sm text-red-600">Não foi possível carregar o relatório. Confira a conexão e tente de novo.</p>}
                {!report && !error && <p className="text-sm text-neutral-400">Calculando…</p>}
                {report && <Report report={report} />}
            </div>
        </div>,
        document.body
    );
}

function Report({ report }: { report: BoardReport }) {
    return (
        <div className="flex flex-col gap-6">
            <dl className="grid grid-cols-3 gap-2">
                <Stat label="Abertos" value={report.open} />
                <Stat label="Atrasados" value={report.overdue} />
                <Stat label="Concluídos em 7 dias" value={report.doneLast7} />
            </dl>

            <section>
                <h3 className="text-sm font-medium">Concluídos por semana</h3>
                <p className="mb-3 text-xs text-neutral-500">Cards que foram para uma coluna de concluídos, de segunda a domingo.</p>
                {report.hasColumns ? <WeeksChart weeks={report.weeks} /> : <Empty>O quadro não tem colunas (um campo de seleção).</Empty>}
            </section>

            <section>
                <h3 className="text-sm font-medium">Atrasados por responsável</h3>
                <p className="mb-3 text-xs text-neutral-500">Cards abertos com o prazo antes de hoje. Um card com duas pessoas conta para as duas.</p>
                {!report.hasDue ? (
                    <Empty>O quadro não tem prazo (um campo de data).</Empty>
                ) : report.overdueByPerson.length === 0 ? (
                    <Empty>Nenhum card atrasado.</Empty>
                ) : (
                    <Bars items={report.overdueByPerson.map((p) => ({ key: p.id ?? "none", label: p.name, value: p.count, text: String(p.count) }))} />
                )}
            </section>

            <section>
                <h3 className="text-sm font-medium">Tempo médio em cada coluna</h3>
                <p className="mb-3 text-xs text-neutral-500">
                    Quanto um card fica na coluna até sair dela, nos últimos {report.days} dias. Conta a partir do histórico dos cards.
                </p>
                {!report.hasColumns ? (
                    <Empty>O quadro não tem colunas (um campo de seleção).</Empty>
                ) : report.timeInColumn.every((c) => c.averageDays === null) ? (
                    <Empty>Ainda não há cards que passaram pelas colunas neste período.</Empty>
                ) : (
                    <Bars
                        items={report.timeInColumn.map((c) => ({
                            key: c.optionId,
                            label: c.name,
                            value: c.averageDays ?? 0,
                            text: c.averageDays === null ? "sem dados" : days(c.averageDays),
                            detail: c.averageDays === null ? "Nenhum card saiu desta coluna no período" : `Média de ${plural(c.stays, "saída", "saídas")} desta coluna`,
                        }))}
                    />
                )}
            </section>
        </div>
    );
}

function Stat({ label, value }: { label: string; value: number }) {
    return (
        <div className="rounded-xl border border-neutral-200 px-3 py-2.5 dark:border-neutral-800">
            <dt className="text-xs text-neutral-500">{label}</dt>
            <dd className="text-2xl font-semibold">{value.toLocaleString("pt-BR")}</dd>
        </div>
    );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-neutral-400">{children}</p>;

/** Colunas por semana. Só a semana atual leva o número; as outras, ao passar o mouse ou na tabela. */
function WeeksChart({ weeks }: { weeks: BoardReport["weeks"] }) {
    const [active, setActive] = useState<number | null>(null);
    const [table, setTable] = useState(false);
    const max = Math.max(1, ...weeks.map((w) => w.done));
    const last = weeks.length - 1;
    const label = (i: number) => (i === last ? "Esta semana" : `Semana de ${dayMonth(weeks[i].start)}`);

    if (table) {
        return (
            <>
                <table className="w-full text-sm tabular-nums">
                    <thead><tr className="text-left text-xs text-neutral-500"><th className="py-1 font-normal">Semana</th><th className="py-1 text-right font-normal">Concluídos</th></tr></thead>
                    <tbody>
                        {weeks.map((w, i) => (
                            <tr key={w.start} className="border-t border-neutral-100 dark:border-neutral-800">
                                <td className="py-1">{label(i)}</td>
                                <td className="py-1 text-right">{w.done}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                <button onClick={() => setTable(false)} className="mt-2 text-xs text-blue-600 hover:underline">Ver como gráfico</button>
            </>
        );
    }

    return (
        <>
            <div className="relative">
                <span className="absolute -top-1 left-0 text-[10px] tabular-nums text-neutral-400">{max}</span>
                <div className="flex h-32 items-end gap-0.5 border-b border-neutral-200 pl-6 dark:border-neutral-700">
                    {weeks.map((w, i) => (
                        <div
                            key={w.start}
                            tabIndex={0}
                            role="img"
                            aria-label={`${label(i)}: ${plural(w.done, "concluído", "concluídos")}`}
                            onPointerEnter={() => setActive(i)}
                            onPointerLeave={() => setActive((a) => (a === i ? null : a))}
                            onFocus={() => setActive(i)}
                            onBlur={() => setActive((a) => (a === i ? null : a))}
                            className="relative flex h-full flex-1 flex-col items-center justify-end outline-none focus-visible:bg-neutral-100 dark:focus-visible:bg-neutral-800"
                        >
                            {(i === last || active === i) && (
                                <span className="mb-1 text-xs font-medium tabular-nums text-neutral-700 dark:text-neutral-200">{w.done}</span>
                            )}
                            <div
                                className={`w-full max-w-6 rounded-t ${BAR} ${active !== null && active !== i ? "opacity-60" : ""}`}
                                style={{ height: `${(w.done / max) * 100}%`, minHeight: w.done ? 2 : 0 }}
                            />
                            {active === i && (
                                <div className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-md bg-neutral-900 px-2 py-1 text-xs text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900">
                                    {label(i)}: {plural(w.done, "concluído", "concluídos")}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
                <div className="flex gap-0.5 pl-6 pt-1">
                    {weeks.map((w, i) => (
                        <span key={w.start} className="flex-1 text-center text-[10px] tabular-nums text-neutral-400">{i === last ? "Atual" : dayMonth(w.start)}</span>
                    ))}
                </div>
            </div>
            <button onClick={() => setTable(true)} className="mt-2 text-xs text-blue-600 hover:underline">Ver como tabela</button>
        </>
    );
}

interface BarItem {
    key: string;
    label: string;
    value: number;
    /** O número na ponta da barra. */
    text: string;
    /** Na dica, ao passar o mouse. */
    detail?: string;
}

/** Barras deitadas, uma por linha, com o valor na ponta. */
function Bars({ items }: { items: BarItem[] }) {
    const max = Math.max(...items.map((i) => i.value)) || 1;
    return (
        <ul className="flex flex-col gap-1.5">
            {items.map((item) => (
                <li key={item.key} title={item.detail} className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-3 text-sm">
                    <span className="truncate text-neutral-700 dark:text-neutral-300" title={item.label}>{item.label}</span>
                    <span className="flex items-center gap-2">
                        <span
                            className={`h-4 rounded-r ${BAR}`}
                            style={{ width: `${(item.value / max) * 85}%`, minWidth: item.value ? 2 : 0 }}
                        />
                        <span className="shrink-0 text-xs tabular-nums text-neutral-600 dark:text-neutral-300">{item.text}</span>
                    </span>
                </li>
            ))}
        </ul>
    );
}
