"use client";

import { useState, useRef, useEffect } from "react";
import { Check } from "lucide-react";
import type { DbProperty, Person, SelectOption, PropertyConfig } from "@/types/database";
import { SELECT_COLOR_CLASSES } from "@/types/database";
import { Avatar } from "@/components/ui/Avatar";
import { Popover } from "@/components/ui/Popover";
import { clsx } from "clsx";

/** "2026-12-04" → "04/12/2026", sem passar por fuso horário. */
export function formatDate(value: string) {
    return value.split("-").reverse().join("/");
}

interface CellProps {
    dbId: string;
    people: Person[];
    property: DbProperty;
    value: unknown;
    canEdit: boolean;
    /** Mostra o texto inteiro, com quebras de linha. */
    expanded?: boolean;
    onChange: (value: unknown) => void;
    onUpdatePropertyConfig?: (propertyId: string, config: PropertyConfig) => void;
}

export function CellRenderer({ dbId, people, property, value, canEdit, expanded, onChange, onUpdatePropertyConfig }: CellProps) {
    switch (property.type) {
        case "TITLE":
        case "TEXT":
        case "URL":
        case "EMAIL":
            // A coluna pode ter sido convertida de outro tipo e ainda guardar um valor que não é texto.
            return <TextCell value={value == null || Array.isArray(value) ? "" : String(value)} canEdit={canEdit} expanded={expanded} onChange={onChange} />;
        case "NUMBER":
            return <NumberCell value={value as number} canEdit={canEdit} onChange={onChange} />;
        case "CHECKBOX":
            return <CheckboxCell value={value as boolean} canEdit={canEdit} onChange={onChange} />;
        case "DATE":
            return <DateCell value={value as string} canEdit={canEdit} onChange={onChange} />;
        case "SELECT":
            return (
                <SelectCell
                    dbId={dbId}
                    property={property}
                    value={value as string}
                    canEdit={canEdit}
                    onChange={onChange}
                    onUpdateConfig={onUpdatePropertyConfig}
                />
            );
        case "MULTI_SELECT":
            return (
                <MultiSelectCell
                    dbId={dbId}
                    property={property}
                    value={value as string[]}
                    canEdit={canEdit}
                    onChange={onChange}
                    onUpdateConfig={onUpdatePropertyConfig}
                />
            );
        case "PERSON":
            return <PersonCell people={people} value={value} canEdit={canEdit} onChange={onChange} />;
        default:
            return <span className="text-neutral-400 text-xs">—</span>;
    }
}

function TextCell({ value, canEdit, expanded, onChange }: { value: string; canEdit: boolean; expanded?: boolean; onChange: (v: unknown) => void }) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(value ?? "");
    /** Texto ao abrir a edição: sair sem mexer não desfaz o que outra pessoa mudou nesse meio-tempo. */
    const [original, setOriginal] = useState("");
    const inputRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => { if (editing) inputRef.current?.focus(); }, [editing]);

    function commit() {
        setEditing(false);
        if (draft !== original) onChange(draft || null);
    }

    if (!editing) {
        return (
            <div
                className={clsx("min-h-[1.75rem] w-full px-2 py-1 text-sm", expanded ? "whitespace-pre-wrap break-words" : "truncate", canEdit && "cursor-text hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded")}
                onClick={() => { if (canEdit) { setDraft(value ?? ""); setOriginal(value ?? ""); setEditing(true); } }}
            >
                {value ?? ""}
            </div>
        );
    }

    return (
        <textarea
            ref={inputRef}
            rows={Math.max(expanded ? 3 : 1, draft.split("\n").length)}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
                // Shift+Enter quebra a linha
                if ((e.key === "Enter" && !e.shiftKey) || e.key === "Escape") { e.preventDefault(); commit(); }
            }}
            className="block w-full resize-none rounded border border-blue-500 bg-white px-2 py-1 text-sm outline-none dark:bg-neutral-900"
        />
    );
}


function NumberCell({ value, canEdit, onChange }: { value: number; canEdit: boolean; onChange: (v: unknown) => void }) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(value != null ? String(value) : "");
    const [original, setOriginal] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => { if (editing) inputRef.current?.focus(); }, [editing]);

    function commit() {
        setEditing(false);
        if (draft !== original) onChange(draft === "" ? null : Number(draft));
    }

    if (!editing) {
        return (
            <div
                className={clsx("min-h-[1.5rem] w-full px-2 py-1 text-right text-sm", canEdit && "cursor-text hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded")}
                onClick={() => { if (canEdit) { const text = value != null ? String(value) : ""; setDraft(text); setOriginal(text); setEditing(true); } }}
            >
                {value != null ? value : ""}
            </div>
        );
    }

    return (
        <input
            ref={inputRef}
            type="number"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); commit(); } }}
            className="w-full rounded border border-blue-500 bg-white px-2 py-1 text-right text-sm outline-none dark:bg-neutral-900"
        />
    );
}

function CheckboxCell({ value, canEdit, onChange }: { value: boolean; canEdit: boolean; onChange: (v: unknown) => void }) {
    return (
        <div className="flex justify-center py-1">
            <input
                type="checkbox"
                checked={!!value}
                disabled={!canEdit}
                onChange={(e) => onChange(e.target.checked)}
                className="h-4 w-4 cursor-pointer accent-blue-600"
            />
        </div>
    );
}

function DateCell({ value, canEdit, onChange }: { value: string; canEdit: boolean; onChange: (v: unknown) => void }) {
    return (
        <div className="px-2 py-1">
            {canEdit ? (
                <input
                    type="date"
                    value={value ?? ""}
                    onChange={(e) => onChange(e.target.value || null)}
                    className="w-full bg-transparent text-sm outline-none"
                />
            ) : (
                <span className="text-sm">{value ? formatDate(String(value)) : ""}</span>
            )}
        </div>
    );
}

/** Cria a opção no servidor e passa para a tela a lista salva, que pode ter opções novas de outras pessoas. */
async function saveOption(
    dbId: string,
    property: DbProperty,
    option: SelectOption,
    onUpdateConfig?: (propertyId: string, config: PropertyConfig) => void
) {
    const res = await fetch(`/api/databases/${dbId}/properties/${property.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ option: { action: "add", option } }),
    }).catch(() => null);
    if (!res?.ok) return false;
    const saved: DbProperty = await res.json();
    onUpdateConfig?.(property.id, saved.config ?? {});
    return true;
}

function SelectCell({
    dbId, property, value, canEdit, onChange, onUpdateConfig,
}: {
    dbId: string;
    property: DbProperty;
    value: string;
    canEdit: boolean;
    onChange: (v: unknown) => void;
    onUpdateConfig?: (propertyId: string, config: PropertyConfig) => void;
}) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const options: SelectOption[] = property.config?.options ?? [];
    const selected = options.find((o) => o.id === value);

    async function addOption(name: string) {
        const colors = ["blue", "green", "red", "yellow", "purple", "pink", "orange", "gray"];
        const opt: SelectOption = { id: crypto.randomUUID(), name, color: colors[options.length % colors.length] };
        if (!(await saveOption(dbId, property, opt, onUpdateConfig))) return;
        onChange(opt.id);
        setOpen(false);
    }

    return (
        <div ref={ref} className="relative">
            <div
                className={clsx("min-h-[1.5rem] px-2 py-1", canEdit && "cursor-pointer")}
                onClick={() => canEdit && setOpen((v) => !v)}
            >
                {selected && (
                    <span className={clsx("rounded px-2 py-0.5 text-xs font-medium", SELECT_COLOR_CLASSES[selected.color] ?? SELECT_COLOR_CLASSES.gray)}>
                        {selected.name}
                    </span>
                )}
            </div>

            {open && (
                <Popover anchorRef={ref} onClose={() => setOpen(false)} className="min-w-[180px] p-2">
                    <SelectDropdown
                        options={options}
                        selectedId={value}
                        onSelect={(id) => { onChange(id || null); setOpen(false); }}
                        onAddOption={addOption}
                    />
                </Popover>
            )}
        </div>
    );
}

function SelectDropdown({
    options, selectedId, onSelect, onAddOption,
}: {
    options: SelectOption[];
    selectedId: string;
    onSelect: (id: string) => void;
    onAddOption: (name: string) => void;
}) {
    const [newName, setNewName] = useState("");

    return (
        <div>
            <div className="mb-1 space-y-0.5">
                <button
                    onClick={() => onSelect("")}
                    className="w-full rounded px-2 py-1 text-left text-xs text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                    Nenhum
                </button>
                {options.map((opt) => (
                    <button
                        key={opt.id}
                        onClick={() => onSelect(opt.id)}
                        className={clsx(
                            "flex w-full items-center gap-2 rounded px-2 py-1 text-left",
                            selectedId === opt.id ? "ring-1 ring-blue-500" : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        )}
                    >
                        <span className={clsx("rounded px-1.5 py-0.5 text-xs font-medium", SELECT_COLOR_CLASSES[opt.color] ?? SELECT_COLOR_CLASSES.gray)}>
                            {opt.name}
                        </span>
                    </button>
                ))}
            </div>
            <div className="flex gap-1 border-t border-neutral-100 pt-2 dark:border-neutral-800">
                <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && newName.trim()) { onAddOption(newName.trim()); setNewName(""); } }}
                    placeholder="Nova opção…"
                    className="flex-1 rounded border border-neutral-200 bg-transparent px-2 py-0.5 text-xs outline-none dark:border-neutral-700"
                />
                <button
                    onClick={() => { if (newName.trim()) { onAddOption(newName.trim()); setNewName(""); } }}
                    className="rounded bg-blue-600 px-2 py-0.5 text-xs text-white hover:bg-blue-700"
                >
                    +
                </button>
            </div>
        </div>
    );
}

function MultiSelectCell({
    dbId, property, value: rawValue, canEdit, onChange, onUpdateConfig,
}: {
    dbId: string;
    property: DbProperty;
    value: unknown;
    canEdit: boolean;
    onChange: (v: unknown) => void;
    onUpdateConfig?: (propertyId: string, config: PropertyConfig) => void;
}) {
    // A coluna pode ter sido convertida de outro tipo e ainda guardar um valor que não é lista.
    const value: string[] = Array.isArray(rawValue) ? rawValue : [];
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const options: SelectOption[] = property.config?.options ?? [];
    const selected = options.filter((o) => value.includes(o.id));

    function toggle(id: string) {
        const next = value.includes(id) ? value.filter((v) => v !== id) : [...value, id];
        onChange(next.length > 0 ? next : null);
    }

    async function addOption(name: string) {
        const colors = ["blue", "green", "red", "yellow", "purple", "pink", "orange", "gray"];
        const opt: SelectOption = { id: crypto.randomUUID(), name, color: colors[options.length % colors.length] };
        if (!(await saveOption(dbId, property, opt, onUpdateConfig))) return;
        toggle(opt.id);
    }

    return (
        <div ref={ref} className="relative">
            <div
                className={clsx("flex min-h-[1.5rem] flex-wrap gap-1 px-2 py-1", canEdit && "cursor-pointer")}
                onClick={() => canEdit && setOpen((v) => !v)}
            >
                {selected.map((opt) => (
                    <span key={opt.id} className={clsx("rounded px-1.5 py-0.5 text-xs font-medium", SELECT_COLOR_CLASSES[opt.color] ?? SELECT_COLOR_CLASSES.gray)}>
                        {opt.name}
                    </span>
                ))}
            </div>

            {open && (
                <Popover anchorRef={ref} onClose={() => setOpen(false)} className="min-w-[200px] p-2">
                    <div className="space-y-0.5">
                        {options.map((opt) => (
                            <button
                                key={opt.id}
                                onClick={() => toggle(opt.id)}
                                className="flex w-full items-center gap-2 rounded px-2 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            >
                                <span className={clsx("h-3 w-3 rounded-full border-2", value.includes(opt.id) ? "border-blue-600 bg-blue-600" : "border-neutral-300")} />
                                <span className={clsx("rounded px-1.5 py-0.5 text-xs font-medium", SELECT_COLOR_CLASSES[opt.color] ?? SELECT_COLOR_CLASSES.gray)}>
                                    {opt.name}
                                </span>
                            </button>
                        ))}
                    </div>
                    <div className="mt-2 flex gap-1 border-t border-neutral-100 pt-2 dark:border-neutral-800">
                        <input
                            placeholder="Nova opção…"
                            className="flex-1 rounded border border-neutral-200 bg-transparent px-2 py-0.5 text-xs outline-none dark:border-neutral-700"
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    const v = (e.target as HTMLInputElement).value.trim();
                                    if (v) { addOption(v); (e.target as HTMLInputElement).value = ""; }
                                }
                            }}
                        />
                    </div>
                </Popover>
            )}
        </div>
    );
}

/** Pessoas escolhidas num campo. Quem saiu do workspace deixa de aparecer. */
export function selectedPeople(people: Person[], value: unknown) {
    return Array.isArray(value) ? people.filter((p) => value.includes(p.id)) : [];
}

function PersonCell({ people, value, canEdit, onChange }: { people: Person[]; value: unknown; canEdit: boolean; onChange: (v: unknown) => void }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const selected = selectedPeople(people, value);

    function toggle(person: Person) {
        const next = selected.includes(person) ? selected.filter((p) => p !== person) : [...selected, person];
        onChange(next.map((p) => p.id));
    }

    return (
        <div ref={ref}>
            <div
                role={canEdit ? "button" : undefined}
                tabIndex={canEdit ? 0 : undefined}
                aria-label={canEdit ? "Escolher pessoas" : undefined}
                className={clsx("flex min-h-[1.75rem] flex-wrap gap-2 px-2 py-1", canEdit && "cursor-pointer")}
                onClick={() => canEdit && setOpen((v) => !v)}
                onKeyDown={(e) => { if (canEdit && e.key === "Enter") setOpen((v) => !v); }}
            >
                {selected.map((person) => (
                    <span key={person.id} className="flex items-center gap-1.5 text-sm">
                        <Avatar name={person.name} color={person.avatarColor} size="sm" />
                        {person.name}
                    </span>
                ))}
            </div>

            {open && (
                <Popover anchorRef={ref} onClose={() => setOpen(false)} className="w-60 p-1">
                    {people.map((person) => (
                        <button
                            key={person.id}
                            aria-pressed={selected.includes(person)}
                            onClick={() => toggle(person)}
                            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                            <Avatar name={person.name} color={person.avatarColor} size="sm" />
                            <span className="flex-1 truncate">{person.name}</span>
                            {selected.includes(person) && <Check className="h-4 w-4 text-blue-600" />}
                        </button>
                    ))}
                </Popover>
            )}
        </div>
    );
}
