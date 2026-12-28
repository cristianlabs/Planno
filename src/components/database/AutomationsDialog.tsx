"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Trash2, X, Zap } from "lucide-react";
import {
    ACTION_TYPES, automationProblem, automationText, CONDITION_TYPES, hasColumn, MAX_ACTIONS, MAX_AUTOMATIONS, MAX_CONDITIONS, MAX_STALE_DAYS,
    statusProperty, TRIGGER_FIELD,
    type Automation, type AutomationAction, type AutomationCondition, type AutomationRule, type AutomationTrigger,
} from "@/lib/automations";
import { isDoneColumn } from "@/lib/cards";
import { Button } from "@/components/ui/Button";
import type { DbProperty } from "@/types/database";
import type { DatabaseController } from "./useDatabase";

/** As ações como a pessoa escolhe: marcar e desmarcar são duas escolhas da mesma ação. */
type ActionKind = "SET_OPTION" | "SET_TODAY" | "CLEAR" | "CHECK_ON" | "CHECK_OFF" | "ASSIGN" | "NOTIFY";

const ACTION_LABELS: Record<ActionKind, string> = {
    SET_OPTION: "Mudar um campo de seleção (mover de coluna)",
    SET_TODAY: "Preencher uma data com hoje",
    CLEAR: "Limpar uma data ou um campo de pessoa",
    CHECK_ON: "Marcar uma caixa",
    CHECK_OFF: "Desmarcar uma caixa",
    ASSIGN: "Pôr uma pessoa num campo de pessoa",
    NOTIFY: "Avisar os responsáveis",
};

const FIELD_TYPES = (kind: ActionKind) =>
    kind === "NOTIFY" ? [] : ACTION_TYPES[kind === "CHECK_ON" || kind === "CHECK_OFF" ? "CHECK" : kind];

/** Uma ação como está no formulário: o campo e o valor podem ainda não servir para o tipo escolhido. */
interface ActionDraft {
    key: number;
    kind: ActionKind;
    fieldId: string;
    valueId: string;
}

const FIRST_DRAFT: ActionDraft = { key: 0, kind: "NOTIFY", fieldId: "", valueId: "" };

/** As condições como a pessoa escolhe, na ordem do menu. */
type TestKind = "HAS" | "LACKS" | "FILLED" | "EMPTY" | "CHECKED_ON" | "CHECKED_OFF";

const TESTS: TestKind[] = ["HAS", "LACKS", "FILLED", "EMPTY", "CHECKED_ON", "CHECKED_OFF"];

const testType = (test: TestKind) => (test === "CHECKED_ON" || test === "CHECKED_OFF" ? "CHECKED" : test);
const testsFor = (property: DbProperty) => TESTS.filter((t) => CONDITION_TYPES[testType(t)].includes(property.type));

function testLabel(test: TestKind, property: DbProperty) {
    switch (test) {
        case "HAS": return property.type === "SELECT" ? "é" : "tem";
        case "LACKS": return property.type === "SELECT" ? "não é" : "não tem";
        case "FILLED": return "está preenchido";
        case "EMPTY": return "está vazio";
        case "CHECKED_ON": return "está marcado";
        case "CHECKED_OFF": return "está desmarcado";
    }
}

/** Uma condição como está no formulário, como em `ActionDraft`. */
interface ConditionDraft {
    key: number;
    fieldId: string;
    test: TestKind;
    valueId: string;
}

const addClass = "mt-2 flex items-center gap-1 rounded px-1 py-1 text-xs font-medium text-violet-700 hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-violet-950";
const removeClass = "mt-5 rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-red-600 dark:hover:bg-neutral-800";
const selectClass = "w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-500 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900";

interface AutomationsDialogProps {
    db: DatabaseController;
    onClose: () => void;
}

const NO_TESTS: ConditionDraft[] = [];

/** Lista as automações do quadro, liga, desliga e exclui, e cria novas. */
export function AutomationsDialog({ db, onClose }: AutomationsDialogProps) {
    const { properties, people } = db;
    const [list, setList] = useState<Automation[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const dialogRef = useRef<HTMLDivElement>(null);
    const url = `/api/databases/${db.id}/automations`;

    const status = statusProperty(properties);
    const columns = status?.config?.options ?? [];
    const [triggerType, setTriggerType] = useState<AutomationTrigger["type"]>(status ? "ENTERED" : "CREATED");
    const [triggerOption, setTriggerOption] = useState(columns.at(-1)?.id ?? "");
    // Card parado interessa antes de concluir: a sugestão é a última coluna que não é de concluídos.
    const [staleOption, setStaleOption] = useState((columns.findLast((o) => !isDoneColumn(o)) ?? columns[0])?.id ?? "");
    const [staleDays, setStaleDays] = useState("5");
    // Sem campo de data no quadro, a primeira ação não pode ser preencher uma.
    const [initialDrafts] = useState<ActionDraft[]>(() => [properties.some((p) => p.type === "DATE") ? { ...FIRST_DRAFT, kind: "SET_TODAY" } : FIRST_DRAFT]);
    const [drafts, setDrafts] = useState(initialDrafts);
    const [tests, setTests] = useState(NO_TESTS);
    /** As ações e condições que a tela sugeriu. Enquanto forem as do formulário, a pessoa ainda não mexeu nelas. */
    const [suggested, setSuggested] = useState({ drafts: initialDrafts, tests: NO_TESTS });
    const [triggerField, setTriggerField] = useState("");
    const [triggerChecked, setTriggerChecked] = useState(true);
    const nextKey = useRef(1);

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
        fetch(url)
            .then((r) => (r.ok ? r.json() : Promise.reject()))
            .then((data: Automation[]) => { if (!stopped) setList(data); })
            .catch(() => { if (!stopped) setError("Não foi possível carregar as automações."); });
        return () => { stopped = true; };
    }, [url]);

    const kinds = (Object.keys(ACTION_LABELS) as ActionKind[]).filter((k) => k === "NOTIFY" || properties.some((p) => FIELD_TYPES(k).includes(p.type)));

    // Campo e valor seguem a ação escolhida: se o escolhido não serve mais, vale o primeiro que serve.
    const forms = drafts.map((draft) => {
        const fields = properties.filter((p) => FIELD_TYPES(draft.kind).includes(p.type));
        const field = fields.find((p) => p.id === draft.fieldId) ?? fields[0];
        const values = draft.kind === "SET_OPTION" ? (field?.config?.options ?? []) : draft.kind === "ASSIGN" ? people : [];
        const value = values.find((v) => v.id === draft.valueId) ?? values[0];
        const { kind } = draft;
        const action: AutomationAction | null =
            kind === "NOTIFY" ? { type: "NOTIFY" }
            : !field ? null
            : kind === "SET_TODAY" || kind === "CLEAR" ? { type: kind, propertyId: field.id }
            : kind === "CHECK_ON" || kind === "CHECK_OFF" ? { type: "CHECK", propertyId: field.id, checked: kind === "CHECK_ON" }
            : !value ? null
            : kind === "SET_OPTION" ? { type: "SET_OPTION", propertyId: field.id, optionId: value.id }
            : { type: "ASSIGN", propertyId: field.id, userId: value.id };
        return { draft, fields, field, values, value, action };
    });

    // Como nas ações: se o campo escolhido não serve para o gatilho, vale o primeiro que serve.
    const triggerFields = (type: AutomationTrigger["type"]) =>
        type === "ASSIGNED" || type === "CHECKED" ? properties.filter((p) => p.type === TRIGGER_FIELD[type]) : [];
    const triggerFieldId = (triggerFields(triggerType).find((p) => p.id === triggerField) ?? triggerFields(triggerType)[0])?.id ?? "";
    const trigger: AutomationTrigger =
        triggerType === "ENTERED" ? { type: "ENTERED", optionId: triggerOption || (columns[0]?.id ?? "") }
        : triggerType === "STALE" ? { type: "STALE", optionId: staleOption, days: Number(staleDays) }
        : triggerType === "ASSIGNED" ? { type: "ASSIGNED", propertyId: triggerFieldId }
        : triggerType === "CHECKED" ? { type: "CHECKED", propertyId: triggerFieldId, checked: triggerChecked }
        : { type: triggerType };
    const badDays = trigger.type === "STALE" && !(Number.isInteger(trigger.days) && trigger.days >= 1 && trigger.days <= MAX_STALE_DAYS);

    // A coluna, ou a caixa, fica de fora quando o gatilho já diz como ela está.
    const testable = properties.filter((p) =>
        testsFor(p).length > 0 && !(hasColumn(trigger) && p.id === status?.id) && !(trigger.type === "CHECKED" && p.id === trigger.propertyId));
    const conditionForms = tests.map((draft) => {
        const field = testable.find((p) => p.id === draft.fieldId) ?? testable[0];
        const options = field ? testsFor(field) : [];
        const test = options.find((t) => t === draft.test) ?? options[0];
        const values = test !== "HAS" && test !== "LACKS" ? [] : field?.type === "PERSON" ? people : (field?.config?.options ?? []);
        const value = values.find((v) => v.id === draft.valueId) ?? values[0];
        const condition: AutomationCondition | null =
            !field || !test ? null
            : test === "CHECKED_ON" || test === "CHECKED_OFF" ? { type: "CHECKED", propertyId: field.id, checked: test === "CHECKED_ON" }
            : test === "EMPTY" || test === "FILLED" ? { type: test, propertyId: field.id }
            : !value ? null
            : { type: test, propertyId: field.id, valueId: value.id };
        return { draft, field, options, test, values, value, condition };
    });

    const rule: AutomationRule = {
        trigger,
        conditions: conditionForms.flatMap((f) => (f.condition ? [f.condition] : [])),
        actions: forms.flatMap((f) => (f.action ? [f.action] : [])),
    };
    const problem =
        badDays ? `Escolha de 1 a ${MAX_STALE_DAYS} dias.` :
        rule.conditions.length < conditionForms.length ? "Escolha o campo e o valor de cada condição."
        : rule.actions.length < forms.length ? "Escolha o campo e o valor de cada ação."
        : automationProblem(rule, properties, people);

    /**
     * As regras que esperam por uma coluna não agem quando é esta regra que move o card para ela. É
     * fácil esperar o contrário, então a tela avisa antes de criar.
     */
    const target = rule.actions.find((a) => a.type === "SET_OPTION" && a.propertyId === status?.id);
    const skipped = target?.type === "SET_OPTION" && list?.some((r) => r.enabled && r.trigger.type === "ENTERED" && r.trigger.optionId === target.optionId)
        ? columns.find((o) => o.id === target.optionId)
        : undefined;

    /**
     * Sugere a ação mais comum do gatilho, se a pessoa ainda não mexeu nas ações: com a checklist
     * pronta ou a caixa marcada, concluir o card; com o card parado, avisar os responsáveis; com um
     * responsável, começar o card, mas só se ele está na primeira coluna: sem isso, pôr alguém num
     * card já concluído o traria de volta.
     */
    function chooseTrigger(type: AutomationTrigger["type"]) {
        setTriggerType(type);
        if (drafts !== suggested.drafts || tests !== suggested.tests) return;
        const moveTo = (option?: { id: string }): ActionDraft[] | null =>
            status && option ? [{ ...FIRST_DRAFT, kind: "SET_OPTION", fieldId: status.id, valueId: option.id }] : null;
        const [first, second] = columns.filter((o) => !isDoneColumn(o));
        const start = type === "ASSIGNED" ? moveTo(second) : null;
        const next = {
            drafts: start
                ?? (type === "CHECKLIST_DONE" || type === "CHECKED" ? moveTo(columns.find(isDoneColumn)) : type === "STALE" ? [FIRST_DRAFT] : null)
                ?? initialDrafts,
            tests: start && status ? [{ key: nextKey.current++, fieldId: status.id, test: "HAS" as const, valueId: first.id }] : NO_TESTS,
        };
        setDrafts(next.drafts);
        setTests(next.tests);
        setSuggested(next);
    }

    const changeTest = (key: number, patch: Partial<ConditionDraft>) =>
        setTests((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
    // A condição nova começa por um campo que ainda não está em outra, de preferência com valores para escolher.
    const addTest = () => {
        const free = testable.filter((p) => !conditionForms.some((f) => f.field?.id === p.id));
        const field = free.find((p) => CONDITION_TYPES.HAS.includes(p.type)) ?? free[0] ?? testable[0];
        setTests((prev) => [...prev, { key: nextKey.current++, fieldId: field?.id ?? "", test: "HAS", valueId: "" }]);
    };
    const removeTest = (key: number) => setTests((prev) => prev.filter((d) => d.key !== key));

    const change = (key: number, patch: Partial<ActionDraft>) =>
        setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
    // A ação nova começa por avisar os responsáveis, a mais comum depois de outra; se a regra já
    // avisa, pela primeira que ainda não está nela.
    const addAction = () =>
        setDrafts((prev) => {
            const kind = prev.some((d) => d.kind === "NOTIFY") ? kinds.find((k) => !prev.some((d) => d.kind === k)) ?? "NOTIFY" : "NOTIFY";
            return [...prev, { key: nextKey.current++, kind, fieldId: "", valueId: "" }];
        });
    const removeAction = (key: number) => setDrafts((prev) => prev.filter((d) => d.key !== key));

    async function request(path: string, method: string, body?: unknown) {
        setBusy(true);
        setError(null);
        const res = await fetch(path, {
            method,
            headers: { "Content-Type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
        }).catch(() => null);
        setBusy(false);
        const data = await res?.json().catch(() => null);
        if (!res?.ok) {
            setError(data?.error ?? "Não foi possível salvar. Confira a conexão e tente de novo.");
            return null;
        }
        return data;
    }

    async function create() {
        if (problem) return;
        const created: Automation | null = await request(url, "POST", rule);
        if (created) setList((prev) => [...(prev ?? []), created]);
    }

    async function toggle(rule: Automation) {
        const saved: Automation | null = await request(`${url}/${rule.id}`, "PATCH", { enabled: !rule.enabled });
        if (saved) setList((prev) => prev?.map((r) => (r.id === rule.id ? saved : r)) ?? null);
    }

    async function remove(rule: Automation) {
        if (!confirm(`Excluir a automação "${automationText(rule, properties, people)}"?`)) return;
        if (await request(`${url}/${rule.id}`, "DELETE")) setList((prev) => prev?.filter((r) => r.id !== rule.id) ?? null);
    }

    const full = (list?.length ?? 0) >= MAX_AUTOMATIONS;

    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/40 backdrop-blur-sm sm:p-4 sm:pt-[10vh]"
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div
                ref={dialogRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-label="Automações do quadro"
                className="min-h-full w-full max-w-2xl bg-white p-4 outline-none dark:bg-neutral-900 sm:min-h-0 sm:rounded-2xl sm:border sm:border-neutral-200 sm:p-5 sm:shadow-2xl sm:dark:border-neutral-700"
            >
                <div className="mb-1 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-base font-semibold"><Zap className="h-4 w-4 text-violet-600" />Automações</h2>
                    <button onClick={onClose} aria-label="Fechar" className="rounded-lg p-2.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 sm:p-1.5">
                        <X className="h-4 w-4" />
                    </button>
                </div>
                <p className="mb-4 text-xs text-neutral-500">
                    O quadro faz mudanças sozinho quando algo acontece com um card, para todos do workspace. As automações agem na ordem
                    da lista, e o que uma delas muda não dispara outras. O prazo vencido e os cards parados são conferidos todo dia às 8h.
                </p>

                {list === null && !error && <p className="text-sm text-neutral-400">Carregando…</p>}
                {list?.length === 0 && <p className="text-sm text-neutral-500">Nenhuma automação ainda. Crie a primeira abaixo.</p>}
                {list && list.length > 0 && (
                    <ul className="divide-y divide-neutral-100 border-y border-neutral-100 dark:divide-neutral-800 dark:border-neutral-800">
                        {list.map((rule) => {
                            const broken = automationProblem(rule, properties, people);
                            return (
                                <li key={rule.id} className="flex items-start gap-3 py-2.5">
                                    <input
                                        type="checkbox"
                                        checked={rule.enabled}
                                        disabled={busy}
                                        onChange={() => toggle(rule)}
                                        aria-label={rule.enabled ? "Desligar a automação" : "Ligar a automação"}
                                        title={rule.enabled ? "Ligada" : "Desligada"}
                                        className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <p className={rule.enabled ? "break-words text-sm" : "break-words text-sm text-neutral-400 line-through"}>
                                            {automationText(rule, properties, people)}.
                                        </p>
                                        {broken && <p className="text-xs text-amber-700 dark:text-amber-400">Não age: {broken}</p>}
                                    </div>
                                    <button
                                        onClick={() => remove(rule)}
                                        disabled={busy}
                                        aria-label="Excluir a automação"
                                        className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-red-600 disabled:opacity-40 dark:hover:bg-neutral-800"
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}

                <fieldset disabled={busy || full || list === null} className="mt-5 rounded-xl border border-neutral-200 p-3 dark:border-neutral-700">
                    <legend className="px-1 text-sm font-medium">Nova automação</legend>
                    <div className={triggerType === "STALE" || triggerType === "CHECKED" ? "grid gap-3 sm:grid-cols-[1.5fr_1fr_7.5rem]" : "grid gap-3 sm:grid-cols-2"}>
                        <label className="flex flex-col gap-1 text-xs text-neutral-500">
                            Quando
                            <select value={triggerType} onChange={(e) => chooseTrigger(e.target.value as AutomationTrigger["type"])} className={selectClass}>
                                {status && <option value="ENTERED">Um card entrar numa coluna</option>}
                                <option value="CREATED">Um card for criado</option>
                                {triggerFields("ASSIGNED").length > 0 && <option value="ASSIGNED">Um campo de pessoa ser preenchido</option>}
                                {triggerFields("CHECKED").length > 0 && <option value="CHECKED">Uma caixa ser marcada</option>}
                                <option value="CHECKLIST_DONE">A checklist ficar toda marcada</option>
                                <option value="OVERDUE">O prazo de um card vencer</option>
                                {status && <option value="STALE">Um card ficar parado numa coluna</option>}
                            </select>
                        </label>
                        {"optionId" in trigger && (
                            <label className="flex flex-col gap-1 text-xs text-neutral-500">
                                Coluna
                                <select
                                    value={trigger.optionId}
                                    onChange={(e) => (trigger.type === "STALE" ? setStaleOption : setTriggerOption)(e.target.value)}
                                    className={selectClass}
                                >
                                    {columns.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                                </select>
                            </label>
                        )}
                        {"propertyId" in trigger && (
                            <label className="flex flex-col gap-1 text-xs text-neutral-500">
                                Campo
                                <select value={trigger.propertyId} onChange={(e) => setTriggerField(e.target.value)} className={selectClass}>
                                    {triggerFields(triggerType).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                                </select>
                            </label>
                        )}
                        {triggerType === "CHECKED" && (
                            <label className="flex flex-col gap-1 text-xs text-neutral-500">
                                Quando for
                                <select value={triggerChecked ? "on" : "off"} onChange={(e) => setTriggerChecked(e.target.value === "on")} className={selectClass}>
                                    <option value="on">Marcada</option>
                                    <option value="off">Desmarcada</option>
                                </select>
                            </label>
                        )}
                        {triggerType === "STALE" && (
                            <label className="flex flex-col gap-1 text-xs text-neutral-500">
                                Dias
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    max={MAX_STALE_DAYS}
                                    value={staleDays}
                                    onChange={(e) => setStaleDays(e.target.value)}
                                    className={selectClass}
                                />
                            </label>
                        )}
                    </div>
                    {triggerType === "ASSIGNED" && (
                        <p className="mt-1 px-1 text-xs text-neutral-500">
                            Age quando o campo estava vazio e ganha alguém. Trocar ou acrescentar pessoas não conta.
                        </p>
                    )}
                    {triggerType === "STALE" && (
                        <p className="mt-1 px-1 text-xs text-neutral-500">
                            Conta os dias corridos desde que o card entrou na coluna, mesmo que tenha sido editado. Age uma vez; se o card sair e voltar,
                            conta de novo. Quem já está lá há mais tempo entra na próxima conferência.
                        </p>
                    )}

                    {conditionForms.length > 0 && (
                        <ul className="mt-3 space-y-2">
                            {conditionForms.map(({ draft, field, options, test, values, value }, index) => (
                                <li key={draft.key} className="flex items-start gap-2">
                                    <div className="grid flex-1 gap-2 sm:grid-cols-3">
                                        <label className="flex flex-col gap-1 text-xs text-neutral-500">
                                            {index === 0 ? "Só se" : "E se"}
                                            <select value={field?.id ?? ""} onChange={(e) => changeTest(draft.key, { fieldId: e.target.value })} className={selectClass}>
                                                {testable.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === status?.id ? " (colunas)" : ""}</option>)}
                                            </select>
                                        </label>
                                        <label className="flex flex-col gap-1 text-xs text-neutral-500">
                                            Condição
                                            <select value={test ?? ""} onChange={(e) => changeTest(draft.key, { test: e.target.value as TestKind })} className={selectClass}>
                                                {field && options.map((t) => <option key={t} value={t}>{testLabel(t, field)}</option>)}
                                            </select>
                                        </label>
                                        {(test === "HAS" || test === "LACKS") && (
                                            <label className="flex flex-col gap-1 text-xs text-neutral-500">
                                                {field?.type === "PERSON" ? "Pessoa" : "Opção"}
                                                <select value={value?.id ?? ""} onChange={(e) => changeTest(draft.key, { valueId: e.target.value })} className={selectClass}>
                                                    {values.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                                                </select>
                                            </label>
                                        )}
                                    </div>
                                    <button type="button" onClick={() => removeTest(draft.key)} aria-label={`Tirar a condição ${index + 1}`} className={removeClass}>
                                        <X className="h-4 w-4" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    {conditionForms.length < MAX_CONDITIONS && testable.length > 0 && (
                        <button type="button" onClick={addTest} className={addClass}>
                            <Plus className="h-3.5 w-3.5" />{conditionForms.length === 0 ? "Só se… (condição)" : "Adicionar outra condição"}
                        </button>
                    )}
                    {conditionForms.length > 0 && (triggerType === "CREATED" || triggerType === "OVERDUE" || triggerType === "STALE") && (
                        <p className="mt-1 px-1 text-xs text-neutral-500">
                            {triggerType === "CREATED"
                                ? "Vale o que o card já tem ao ser criado, e não o que for preenchido depois."
                                : triggerType === "OVERDUE"
                                    ? "É conferida uma vez, na manhã seguinte ao prazo. Se não valer ali, a regra não age nesse prazo."
                                    : "É conferida uma vez, quando o card completa os dias. Se não valer ali, a regra só confere de novo se ele sair e voltar."}
                        </p>
                    )}

                    <ol className="mt-3 space-y-2">
                        {forms.map(({ draft, fields, field, values, value }, index) => (
                            <li key={draft.key} className="flex items-start gap-2">
                                <div className="grid flex-1 gap-2 sm:grid-cols-[1.5fr_1fr_1fr]">
                                    <label className="flex flex-col gap-1 text-xs text-neutral-500">
                                        {index === 0 ? "Então" : "E"}
                                        <select value={draft.kind} onChange={(e) => change(draft.key, { kind: e.target.value as ActionKind })} className={selectClass}>
                                            {kinds.map((k) => <option key={k} value={k}>{ACTION_LABELS[k]}</option>)}
                                        </select>
                                    </label>
                                    {draft.kind !== "NOTIFY" && (
                                        <label className="flex flex-col gap-1 text-xs text-neutral-500">
                                            Campo
                                            <select value={field?.id ?? ""} onChange={(e) => change(draft.key, { fieldId: e.target.value })} className={selectClass}>
                                                {fields.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === status?.id ? " (colunas)" : ""}</option>)}
                                            </select>
                                        </label>
                                    )}
                                    {(draft.kind === "SET_OPTION" || draft.kind === "ASSIGN") && (
                                        <label className="flex flex-col gap-1 text-xs text-neutral-500">
                                            {draft.kind === "SET_OPTION" ? "Opção" : "Pessoa"}
                                            <select value={value?.id ?? ""} onChange={(e) => change(draft.key, { valueId: e.target.value })} className={selectClass}>
                                                {values.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                                            </select>
                                        </label>
                                    )}
                                </div>
                                {forms.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() => removeAction(draft.key)}
                                        aria-label={`Tirar a ação ${index + 1}`}
                                        className={removeClass}
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                )}
                            </li>
                        ))}
                    </ol>
                    {forms.length < MAX_ACTIONS && (
                        <button type="button" onClick={addAction} className={addClass}>
                            <Plus className="h-3.5 w-3.5" />Adicionar outra ação
                        </button>
                    )}
                    {!problem && (
                        <p className="mt-3 rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900 dark:bg-violet-950 dark:text-violet-200">
                            {automationText(rule, properties, people)}.
                        </p>
                    )}
                    {!problem && skipped && (
                        <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                            As automações de quando um card entra em “{skipped.name}” não vão agir quando esta regra o mover. Se quiser o mesmo efeito, acrescente aqui as ações delas.
                        </p>
                    )}
                    {problem && <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">{problem}</p>}
                    {drafts.some((d) => d.kind === "NOTIFY") && <p className="mt-2 text-xs text-neutral-500">Avisa no sino quem está nos campos de pessoa do card, menos quem fez a mudança{triggerType === "ASSIGNED" && " e quem acabou de entrar no campo, que já recebe o aviso de atribuição"}.</p>}
                    <div className="mt-3 flex justify-end">
                        <Button size="sm" onClick={create} disabled={!!problem} loading={busy}>Criar automação</Button>
                    </div>
                </fieldset>
                {full && <p className="mt-2 text-xs text-neutral-500">O quadro já tem {MAX_AUTOMATIONS} automações, o máximo.</p>}
                {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
            </div>
        </div>,
        document.body
    );
}
