"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import { FileUp, X } from "lucide-react";
import { PROPERTY_TYPE_LABELS } from "@/types/database";
import { CsvError, decodeCsv, parseCsv, type Sheet } from "@/lib/csv";
import {
    cleanTrello, convertColumn, MAX_IMPORT_COLUMNS, MAX_IMPORT_ROWS, NEW_FIELD_TYPES, suggestTargets,
    type ImportTarget, type NewFieldType,
} from "@/lib/import-cards";
import { Button } from "@/components/ui/Button";
import type { DatabaseController } from "./useDatabase";

/** A Vercel recusa pedidos acima de 4,5 MB, e os textos crescem um pouco no envio. */
const MAX_SIZE = 3 * 1024 * 1024;
const NEW = "novo:";

const toValue = (target: ImportTarget) => (!target ? "" : "create" in target ? NEW + target.create : target.propertyId);
const toTarget = (value: string): ImportTarget =>
    !value ? null : value.startsWith(NEW) ? { create: value.slice(NEW.length) as NewFieldType } : { propertyId: value };

const count = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;

interface ImportDialogProps {
    db: DatabaseController;
    onClose: () => void;
}

/** Importa um CSV: escolhe o arquivo, confere para onde vai cada coluna e cria um card por linha. */
export function ImportDialog({ db, onClose }: ImportDialogProps) {
    const [file, setFile] = useState<{ name: string; sheet: Sheet } | null>(null);
    const [chosen, setChosen] = useState<ImportTarget[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [importing, setImporting] = useState(false);
    const [imported, setImported] = useState<number | null>(null);
    const dialogRef = useRef<HTMLDivElement>(null);
    const { properties, people } = db;

    useEffect(() => { dialogRef.current?.focus(); }, []);
    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape" && !e.defaultPrevented && !importing) onClose();
        }
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [importing, onClose]);

    async function choose(e: ChangeEvent<HTMLInputElement>) {
        const picked = e.target.files?.[0];
        e.target.value = ""; // Permite escolher o mesmo arquivo de novo, depois de corrigido.
        if (!picked) return;
        setError(null);
        setFile(null);
        try {
            if (picked.size > MAX_SIZE) throw new CsvError("O arquivo passa do limite de 3 MB.");
            const sheet = cleanTrello(parseCsv(decodeCsv(new Uint8Array(await picked.arrayBuffer()))));
            if (sheet.rows.length > MAX_IMPORT_ROWS)
                throw new CsvError(`A planilha tem ${count(sheet.rows.length, "linha", "linhas")}, e o limite é ${MAX_IMPORT_ROWS.toLocaleString("pt-BR")}. Divida em mais de um arquivo.`);
            setFile({ name: picked.name, sheet });
            setChosen(suggestTargets(sheet, properties));
        } catch (e) {
            setError(e instanceof CsvError ? e.message : "Não foi possível ler este arquivo.");
        }
    }

    // Um campo excluído por outra pessoa enquanto a janela está aberta volta a "Não importar".
    const targets = useMemo(
        () => chosen.map((t) => (t && "propertyId" in t && !properties.some((p) => p.id === t.propertyId) ? null : t)),
        [chosen, properties]
    );

    // A mesma conversão do servidor, para avisar antes do que vai ficar de fora.
    const problems = useMemo(() => targets.map((target, i) => {
        if (!target || !file) return null;
        const property = "propertyId" in target ? properties.find((p) => p.id === target.propertyId) : undefined;
        const type = "create" in target ? target.create : property!.type;
        const { rejected, rejectedRows } = convertColumn(type, file.sheet.rows.map((r) => r[i]), property?.config?.options ?? [], people);
        return rejectedRows > 0 ? { type, rejected, rejectedRows } : null;
    }), [targets, file, properties, people]);

    const title = properties.find((p) => p.type === "TITLE");
    const hasTitle = targets.some((t) => t && "propertyId" in t && t.propertyId === title?.id);
    const columns = targets.filter(Boolean).length;
    const blocked = !hasTitle
        ? `Escolha qual coluna vai para "${title?.name}", o título dos cards.`
        : columns > MAX_IMPORT_COLUMNS ? `Escolha no máximo ${MAX_IMPORT_COLUMNS} colunas.` : null;

    function setTarget(index: number, target: ImportTarget) {
        setChosen(targets.map((t, i) => {
            if (i === index) return target;
            // Cada campo recebe uma coluna só: a que estava com ele deixa de ser importada.
            const taken = t && target && "propertyId" in t && "propertyId" in target && t.propertyId === target.propertyId;
            return taken ? null : t;
        }));
    }

    async function submit() {
        if (!file) return;
        setImporting(true);
        setError(null);
        const picked = targets.flatMap((target, i) => (target ? [i] : []));
        const failure = await db.importSheet(
            picked.map((i) => ({ name: file.sheet.headers[i], target: targets[i] })),
            file.sheet.rows.map((row) => picked.map((i) => row[i]))
        );
        setImporting(false);
        if (failure) setError(failure);
        else setImported(file.sheet.rows.length);
    }

    const picker = (label: string, primary: boolean) => (
        <label
            className={
                primary
                    ? "flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-sm font-medium text-neutral-700 focus-within:ring-2 focus-within:ring-blue-500 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                    : "cursor-pointer text-xs text-blue-600 focus-within:underline hover:underline"
            }
        >
            {primary && <FileUp className="h-6 w-6 text-neutral-400" />}
            {label}
            <input type="file" accept=".csv,.tsv,.txt,text/csv" onChange={choose} disabled={importing} className="sr-only" />
        </label>
    );

    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/40 backdrop-blur-sm sm:p-4 sm:pt-[10vh]"
            onClick={(e) => { if (e.target === e.currentTarget && !importing) onClose(); }}
        >
            <div
                ref={dialogRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-label="Importar planilha CSV"
                className="min-h-full w-full max-w-2xl bg-white p-4 outline-none dark:bg-neutral-900 sm:min-h-0 sm:rounded-2xl sm:border sm:border-neutral-200 sm:p-5 sm:shadow-2xl sm:dark:border-neutral-700"
            >
                <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-base font-semibold">Importar planilha CSV</h2>
                    <button onClick={onClose} disabled={importing} aria-label="Fechar" className="rounded-lg p-2.5 text-neutral-400 hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-neutral-800 sm:p-1.5">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {imported !== null ? (
                    <>
                        <p role="status" className="text-sm">
                            {count(imported, "card importado", "cards importados")}. {imported === 1 ? "Ele está" : "Eles estão"} no fim do quadro.
                        </p>
                        <div className="mt-5 flex justify-end"><Button onClick={onClose}>Ver o quadro</Button></div>
                    </>
                ) : !file ? (
                    <>
                        {picker("Escolher arquivo CSV", true)}
                        <p className="mt-3 text-xs text-neutral-500">
                            A primeira linha precisa ter os nomes das colunas. Cada linha abaixo vira um card.
                            No Excel, use Salvar como → CSV. No Google Planilhas, Arquivo → Fazer download → CSV.
                        </p>
                    </>
                ) : (
                    <>
                        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                            <span className="min-w-0 break-words">
                                <strong className="font-medium">{file.name}</strong>: {count(file.sheet.rows.length, "linha", "linhas")}
                            </span>
                            {picker("Trocar arquivo", false)}
                        </div>
                        <p className="mb-2 text-xs text-neutral-500">Confira para onde vai cada coluna da planilha.</p>
                        <ul className="divide-y divide-neutral-100 border-y border-neutral-100 dark:divide-neutral-800 dark:border-neutral-800">
                            {file.sheet.headers.map((header, i) => {
                                const examples = file.sheet.rows.map((r) => r[i]).filter(Boolean).slice(0, 3).join(" · ");
                                const problem = problems[i];
                                return (
                                    <li key={i} className="grid gap-x-4 gap-y-1 py-2.5 sm:grid-cols-2 sm:items-center">
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-medium" title={header}>{header}</p>
                                            <p className="truncate text-xs text-neutral-500">{examples || "Sem dados"}</p>
                                        </div>
                                        <select
                                            aria-label={`Destino da coluna ${header}`}
                                            value={toValue(targets[i])}
                                            disabled={importing}
                                            onChange={(e) => setTarget(i, toTarget(e.target.value))}
                                            className="w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-900"
                                        >
                                            <option value="">Não importar</option>
                                            <optgroup label="Campos do quadro">
                                                {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                                            </optgroup>
                                            <optgroup label="Criar um campo novo">
                                                {NEW_FIELD_TYPES.map((t) => <option key={t} value={NEW + t}>Novo campo: {PROPERTY_TYPE_LABELS[t]}</option>)}
                                            </optgroup>
                                        </select>
                                        {problem && (
                                            <p className="break-words text-xs text-amber-700 dark:text-amber-400 sm:col-span-2">
                                                {count(problem.rejectedRows, "linha com valor não reconhecido", "linhas com valores não reconhecidos")}:{" "}
                                                {problem.rejected.slice(0, 3).map((t) => `"${t.length > 40 ? `${t.slice(0, 40)}…` : t}"`).join(", ")}
                                                {problem.rejected.length > 3 && ` e mais ${problem.rejected.length - 3}`}. O card entra sem esse valor.
                                                {problem.type === "PERSON" && " Pessoas são reconhecidas pelo nome que usam no Planno."}
                                                {problem.type === "DATE" && " Use dia/mês/ano."}
                                            </p>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                        {blocked && <p className="mt-3 text-sm text-amber-700 dark:text-amber-400">{blocked}</p>}
                        <div className="mt-5 flex justify-end gap-2">
                            <Button variant="ghost" onClick={onClose} disabled={importing}>Cancelar</Button>
                            <Button onClick={submit} loading={importing} disabled={!!blocked}>
                                Importar {count(file.sheet.rows.length, "card", "cards")}
                            </Button>
                        </div>
                    </>
                )}
                {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">{error}</p>}
            </div>
        </div>,
        document.body
    );
}
