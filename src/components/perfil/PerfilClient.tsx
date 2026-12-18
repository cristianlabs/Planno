"use client";

import { useState } from "react";
import { User, Mail, FileText, Lock, Building2, Calendar, Check, AlertCircle } from "lucide-react";
import { clsx } from "clsx";
import { signOut, useSession } from "next-auth/react";
import { AVATAR_COLORS, avatarColorClass, type AvatarColor } from "@/components/ui/Avatar";
import { DeleteAccountCard } from "./DeleteAccountCard";
import { PushCard } from "./PushCard";
import { SessionsCard } from "./SessionsCard";
import { TwoFactorCard } from "./TwoFactorCard";
import { passwordSchema } from "@/lib/validations/auth";

interface UserData {
    id: string;
    name: string;
    email: string;
    avatar: string | null;
    avatarColor: string | null;
    bio: string | null;
    weeklyDigest: boolean;
    createdAt: Date;
}

interface WorkspaceInfo {
    id: string;
    name: string;
    icon: string | null;
    role: string;
    memberCount: number;
}

interface Props {
    user: UserData;
    twoFactor: { enabled: boolean; recoveryLeft: number };
    workspaces: WorkspaceInfo[];
    pageCount: number;
}

const COLOR_NAMES: Record<AvatarColor, string> = {
    blue: "azul", purple: "roxa", green: "verde", red: "vermelha",
    orange: "laranja", pink: "rosa", teal: "verde-azulada", indigo: "anil",
};

const ROLE_LABELS: Record<string, string> = {
    OWNER: "Proprietário",
    ADMIN: "Administrador",
    MEMBER: "Membro",
    GUEST: "Convidado",
};


type Tab = "dados" | "seguranca";

export function PerfilClient({ user, twoFactor, workspaces, pageCount }: Props) {
    const [tab, setTab] = useState<Tab>("dados");
    const [twoFactorOn, setTwoFactorOn] = useState(twoFactor.enabled);

    // Dados básicos
    const [name, setName] = useState(user.name);
    const [bio, setBio] = useState(user.bio ?? "");
    const [avatarColor, setAvatarColor] = useState(user.avatarColor);
    const [weeklyDigest, setWeeklyDigest] = useState(user.weeklyDigest);
    const [digestError, setDigestError] = useState("");
    const { update: refreshSession } = useSession();
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState("");

    // Segurança
    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [pwSaving, setPwSaving] = useState(false);
    const [pwSaved, setPwSaved] = useState(false);
    const [pwError, setPwError] = useState("");

    async function saveProfile() {
        if (!name.trim()) return;
        setSaving(true);
        setError("");
        const res = await fetch(`/api/users/${user.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: name.trim(), bio: bio.trim() || null }),
        });
        setSaving(false);
        if (res.ok) { setSaved(true); setTimeout(() => setSaved(false), 2500); }
        else { const d = await res.json(); setError(d.error ?? "Erro ao salvar"); }
    }

    /** Salva na hora; o menu lateral e os comentários passam a usar a cor nova. */
    async function pickColor(color: AvatarColor) {
        const previous = avatarColor;
        setAvatarColor(color);
        setError("");
        const res = await fetch(`/api/users/${user.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ avatarColor: color }),
        }).catch(() => null);
        if (!res?.ok) {
            setAvatarColor(previous);
            setError("Não foi possível salvar a cor.");
            return;
        }
        refreshSession();
    }

    /** Salva na hora, como a cor do avatar. */
    async function toggleWeeklyDigest() {
        const next = !weeklyDigest;
        setWeeklyDigest(next);
        setDigestError("");
        const res = await fetch(`/api/users/${user.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ weeklyDigest: next }),
        }).catch(() => null);
        if (!res?.ok) {
            setWeeklyDigest(!next);
            setDigestError("Não foi possível salvar. Tente de novo.");
        }
    }

    async function changePassword() {
        if (!currentPassword || !newPassword) { setPwError("Preencha todos os campos"); return; }
        if (newPassword !== confirmPassword) { setPwError("As senhas não coincidem"); return; }
        const valid = passwordSchema.safeParse(newPassword);
        if (!valid.success) { setPwError(valid.error.issues[0].message); return; }
        setPwSaving(true);
        setPwError("");
        const res = await fetch(`/api/users/${user.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ currentPassword, newPassword }),
        });
        if (res.ok) {
            // A troca encerra todas as sessões, inclusive esta.
            setPwSaved(true);
            setTimeout(() => signOut({ callbackUrl: "/login?senha=alterada" }), 1200);
        } else {
            setPwSaving(false);
            const d = await res.json();
            setPwError(d.error ?? "Erro ao alterar senha");
        }
    }

    const initial = name?.[0]?.toUpperCase() ?? "U";

    return (
        <div className="mx-auto max-w-3xl px-4 sm:px-8 pb-24 pt-8 sm:pt-12">
            {}
            <div className="mb-8 flex items-center gap-5">
                <div className={clsx("flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl text-3xl font-bold text-white", avatarColorClass(avatarColor))}>
                    {initial}
                </div>
                <div>
                    <h1 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">{name || "Meu Perfil"}</h1>
                    <p className="text-sm text-neutral-500">{user.email}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                        {(Object.entries(AVATAR_COLORS) as [AvatarColor, string][]).map(([color, bg]) => (
                            <button
                                key={color}
                                onClick={() => pickColor(color)}
                                aria-label={`Cor ${COLOR_NAMES[color]}`}
                                aria-pressed={avatarColorClass(avatarColor) === bg}
                                className={clsx("h-5 w-5 rounded-full transition-transform hover:scale-110", bg, avatarColorClass(avatarColor) === bg && "ring-2 ring-offset-2 ring-neutral-400 dark:ring-offset-neutral-900")}
                            />
                        ))}
                    </div>
                </div>
            </div>

            {/* Stats */}
            <div className="mb-8 grid gap-4 sm:grid-cols-3">
                {[
                    { icon: Building2, label: "Workspaces", value: workspaces.length },
                    { icon: FileText, label: "Páginas criadas", value: pageCount },
                    { icon: Calendar, label: "Membro desde", value: new Date(user.createdAt).toLocaleDateString("pt-BR", { month: "short", year: "numeric" }) },
                ].map(({ icon: Icon, label, value }) => (
                    <div key={label} className="flex items-center gap-3 rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-950/50">
                            <Icon className="h-4 w-4 text-blue-600" />
                        </div>
                        <div>
                            <p className="text-xs text-neutral-500">{label}</p>
                            <p className="font-semibold text-neutral-900 dark:text-neutral-100">{value}</p>
                        </div>
                    </div>
                ))}
            </div>

            {}
            <div className="mb-6 flex gap-1 rounded-xl border border-neutral-200 bg-neutral-50 p-1 dark:border-neutral-800 dark:bg-neutral-900">
                {(["dados", "seguranca"] as Tab[]).map((t) => (
                    <button
                        key={t}
                        onClick={() => setTab(t)}
                        className={clsx(
                            "flex-1 rounded-lg py-2 text-sm font-medium transition-colors",
                            tab === t
                                ? "bg-white text-neutral-900 shadow-sm dark:bg-neutral-800 dark:text-neutral-100"
                                : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
                        )}
                    >
                        {t === "dados" ? "Dados do perfil" : "Segurança"}
                    </button>
                ))}
            </div>

            {/* Tab: Dados */}
            {tab === "dados" && (
                <div className="flex flex-col gap-5">
                    <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
                        <h3 className="mb-4 font-semibold text-neutral-800 dark:text-neutral-200">Informações pessoais</h3>
                        <div className="flex flex-col gap-4">
                            <div>
                                <label className="mb-1.5 block text-sm font-medium text-neutral-700 dark:text-neutral-300">
                                    Nome completo
                                </label>
                                <div className="relative">
                                    <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                                    <input
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        placeholder="Seu nome"
                                        className="w-full rounded-lg border border-neutral-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="mb-1.5 block text-sm font-medium text-neutral-700 dark:text-neutral-300">
                                    Email
                                </label>
                                <div className="relative">
                                    <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                                    <input
                                        value={user.email}
                                        disabled
                                        className="w-full rounded-lg border border-neutral-200 bg-neutral-50 py-2 pl-9 pr-3 text-sm text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800/50 dark:text-neutral-400"
                                    />
                                </div>
                                <p className="mt-1 text-xs text-neutral-400">O email não pode ser alterado</p>
                            </div>

                            <div>
                                <label className="mb-1.5 block text-sm font-medium text-neutral-700 dark:text-neutral-300">
                                    Bio
                                </label>
                                <textarea
                                    value={bio}
                                    onChange={(e) => setBio(e.target.value)}
                                    rows={3}
                                    maxLength={300}
                                    placeholder="Conte um pouco sobre você…"
                                    className="w-full resize-none rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                                />
                                <p className="mt-0.5 text-right text-xs text-neutral-400">{bio.length}/300</p>
                            </div>
                        </div>

                        {error && (
                            <div className="mt-3 flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-400">
                                <AlertCircle className="h-4 w-4 shrink-0" /> {error}
                            </div>
                        )}

                        <div className="mt-4 flex justify-end">
                            <button
                                onClick={saveProfile}
                                disabled={saving || !name.trim()}
                                className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                            >
                                {saved ? <><Check className="h-4 w-4" /> Salvo!</> : saving ? "Salvando…" : "Salvar alterações"}
                            </button>
                        </div>
                    </div>

                    <PushCard userId={user.id} />

                    <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
                        <h3 className="mb-4 font-semibold text-neutral-800 dark:text-neutral-200">E-mails</h3>
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <p id="weekly-digest-label" className="text-sm font-medium text-neutral-800 dark:text-neutral-200">Resumo semanal</p>
                                <p className="mt-0.5 text-xs text-neutral-500">
                                    Uma vez por semana, no dia escolhido pelo proprietário de cada workspace, os cards em que você é
                                    responsável: atrasados, dos próximos 7 dias e sem prazo. Desligado, você não recebe o resumo de nenhum workspace.
                                </p>
                            </div>
                            <button
                                role="switch"
                                aria-checked={weeklyDigest}
                                aria-labelledby="weekly-digest-label"
                                onClick={toggleWeeklyDigest}
                                className={clsx(
                                    "relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors",
                                    weeklyDigest ? "bg-blue-600" : "bg-neutral-300 dark:bg-neutral-700"
                                )}
                            >
                                <span
                                    className={clsx(
                                        "absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform",
                                        weeklyDigest ? "translate-x-[22px]" : "translate-x-0.5"
                                    )}
                                />
                            </button>
                        </div>
                        {digestError && (
                            <div className="mt-3 flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-400">
                                <AlertCircle className="h-4 w-4 shrink-0" /> {digestError}
                            </div>
                        )}
                    </div>

                    <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
                        <h3 className="mb-4 font-semibold text-neutral-800 dark:text-neutral-200">Meus workspaces</h3>
                        <div className="flex flex-col gap-2">
                            {workspaces.map((ws) => (
                                <div key={ws.id} className="flex items-center gap-3 rounded-lg border border-neutral-100 px-3 py-2.5 dark:border-neutral-800">
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
                                        {ws.icon ?? ws.name[0].toUpperCase()}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">{ws.name}</p>
                                        <p className="text-xs text-neutral-400">{ROLE_LABELS[ws.role] ?? ws.role}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {}
            {/* Escondida, e não retirada: trocar de aba no meio da ativação não perde os códigos de recuperação. */}
            <div className={clsx("flex flex-col gap-5", tab !== "seguranca" && "hidden")}>
                <TwoFactorCard {...twoFactor} onToggle={setTwoFactorOn} />
                <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
                    <h3 className="mb-4 font-semibold text-neutral-800 dark:text-neutral-200">Alterar senha</h3>
                    <div className="flex flex-col gap-4">
                        {[
                            { label: "Senha atual", value: currentPassword, setter: setCurrentPassword, placeholder: "••••••••" },
                            { label: "Nova senha", value: newPassword, setter: setNewPassword, placeholder: "Mín. 8 caracteres" },
                            { label: "Confirmar nova senha", value: confirmPassword, setter: setConfirmPassword, placeholder: "Repita a nova senha" },
                        ].map(({ label, value, setter, placeholder }) => (
                            <div key={label}>
                                <label className="mb-1.5 block text-sm font-medium text-neutral-700 dark:text-neutral-300">{label}</label>
                                <div className="relative">
                                    <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                                    <input
                                        type="password"
                                        value={value}
                                        onChange={(e) => setter(e.target.value)}
                                        placeholder={placeholder}
                                        className="w-full rounded-lg border border-neutral-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                                    />
                                </div>
                            </div>
                        ))}
                    </div>

                    {pwError && (
                        <div className="mt-3 flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-400">
                            <AlertCircle className="h-4 w-4 shrink-0" /> {pwError}
                        </div>
                    )}

                    <div className="mt-4 flex justify-end">
                        <button
                            onClick={changePassword}
                            disabled={pwSaving}
                            className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                            {pwSaved ? <><Check className="h-4 w-4" /> Senha alterada!</> : pwSaving ? "Alterando…" : "Alterar senha"}
                        </button>
                    </div>
                </div>
                <SessionsCard userId={user.id} />
                <DeleteAccountCard userId={user.id} twoFactor={twoFactorOn} owned={workspaces.filter((w) => w.role === "OWNER")} />
            </div>
        </div>
    );
}
