"use client";

import { useState } from "react";
import { User, Building2, Users, Shield, Trash2, Crown, ChevronDown, Mail } from "lucide-react";
import { clsx } from "clsx";
import { OwnerActions } from "./OwnerActions";

const ROLE_LABELS: Record<string, string> = {
  OWNER: "Proprietário",
  ADMIN: "Administrador",
  MEMBER: "Membro",
  GUEST: "Convidado",
};

const ROLE_ICONS: Record<string, React.ReactNode> = {
  OWNER: <Crown className="h-3.5 w-3.5 text-yellow-500" />,
  ADMIN: <Shield className="h-3.5 w-3.5 text-blue-500" />,
  MEMBER: <User className="h-3.5 w-3.5 text-neutral-400" />,
  GUEST: <User className="h-3.5 w-3.5 text-neutral-300" />,
};

interface Invite {
  id: string;
  email: string;
  role: string;
}

interface Props {
  initialTab: Tab;
  invites: Invite[];
  user: { id: string; name: string; email: string; avatar: string | null };
  workspace: { id: string; name: string; icon: string | null; myRole: string; digestDay: number | null; deleteAt: string | null };
  members: {
    id: string;
    role: string;
    joinedAt: string;
    receivesDigest?: boolean;
    user: { id: string; name: string; email: string; avatar: string | null; weeklyDigest?: boolean };
  }[];
}

type Tab = "perfil" | "workspace" | "membros" | "resumo";

const DIGEST_DAYS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

export function ConfiguracoesClient({ initialTab, user, workspace, members: initialMembers, invites: initialInvites }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [members, setMembers] = useState(initialMembers);
  const [invites, setInvites] = useState(initialInvites);
  const [inviteLink, setInviteLink] = useState("");

  const [name, setName] = useState(user.name);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);

  const [wsName, setWsName] = useState(workspace.name);
  const [wsSaving, setWsSaving] = useState(false);
  const [wsSaved, setWsSaved] = useState(false);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("MEMBER");
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState("");

  const canManage = workspace.myRole === "OWNER" || workspace.myRole === "ADMIN";
  const isOwner = workspace.myRole === "OWNER";

  const [digestDay, setDigestDay] = useState(workspace.digestDay);
  const [digestError, setDigestError] = useState("");

  /** Salva na hora. Se der errado, volta ao que estava e avisa. */
  async function saveDigestDay(day: number | null) {
    const previous = digestDay;
    setDigestDay(day);
    setDigestError("");
    const res = await fetch(`/api/workspaces/${workspace.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ digestDay: day }),
    }).catch(() => null);
    if (!res?.ok) {
      setDigestDay(previous);
      setDigestError("Não foi possível salvar o dia. Tente de novo.");
    }
  }

  async function setReceivesDigest(memberId: string, receivesDigest: boolean) {
    setMembers((prev) => prev.map((m) => (m.id === memberId ? { ...m, receivesDigest } : m)));
    setDigestError("");
    const res = await fetch(`/api/workspaces/${workspace.id}/members/${memberId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ receivesDigest }),
    }).catch(() => null);
    if (!res?.ok) {
      setMembers((prev) => prev.map((m) => (m.id === memberId ? { ...m, receivesDigest: !receivesDigest } : m)));
      setDigestError("Não foi possível salvar. Tente de novo.");
    }
  }

  async function saveName() {
    if (!name.trim() || name === user.name) return;
    setNameSaving(true);
    await fetch(`/api/users/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim() }),
    });
    setNameSaving(false);
    setNameSaved(true);
    setTimeout(() => setNameSaved(false), 2000);
  }

  async function saveWorkspace() {
    if (!wsName.trim() || wsName === workspace.name) return;
    setWsSaving(true);
    await fetch(`/api/workspaces/${workspace.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: wsName.trim() }),
    });
    setWsSaving(false);
    setWsSaved(true);
    setTimeout(() => setWsSaved(false), 2000);
  }

  async function invite() {
    if (!inviteEmail.trim()) return;
    setInviting(true);
    setInviteError("");
    setInviteLink("");
    const res = await fetch(`/api/workspaces/${workspace.id}/members`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
    });
    setInviting(false);
    if (res.ok) {
      // Todo convite espera a resposta da pessoa, tenha ela conta ou não.
      const data = await res.json();
      setInvites((prev) => [...prev.filter((i) => i.id !== data.invite.id), data.invite]);
      setInviteLink(data.link);
      setInviteEmail("");
    } else {
      const err = await res.json();
      setInviteError(err.error ?? "Erro ao convidar");
    }
  }

  async function cancelInvite(id: string) {
    const res = await fetch(`/api/workspaces/${workspace.id}/invites/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setInviteError("Não foi possível cancelar o convite");
    setInvites((prev) => prev.filter((i) => i.id !== id));
    setInviteLink("");
  }

  async function removeMember(memberId: string) {
    await fetch(`/api/workspaces/${workspace.id}/members/${memberId}`, { method: "DELETE" });
    setMembers((prev) => prev.filter((m) => m.id !== memberId));
  }

  async function changeRole(memberId: string, role: string) {
    await fetch(`/api/workspaces/${workspace.id}/members/${memberId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    setMembers((prev) => prev.map((m) => (m.id === memberId ? { ...m, role } : m)));
  }

  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key: "perfil", label: "Meu perfil", icon: <User className="h-4 w-4" /> },
    { key: "workspace", label: "Workspace", icon: <Building2 className="h-4 w-4" /> },
    { key: "membros", label: "Membros", icon: <Users className="h-4 w-4" /> },
    ...(isOwner ? [{ key: "resumo" as Tab, label: "Resumo por e-mail", icon: <Mail className="h-4 w-4" /> }] : []),
  ];

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-8 md:flex-row px-4 sm:px-8 py-8 sm:py-12">
      {/* Sidebar */}
      <nav className="shrink-0 md:w-48">
        <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-neutral-400">Configurações</p>
        <div className="flex flex-wrap gap-0.5 md:flex-col">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={clsx(
                "flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                tab === t.key
                  ? "bg-neutral-200 text-neutral-900 dark:bg-neutral-700 dark:text-neutral-100"
                  : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
              )}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      </nav>

      {/* Content */}
      <div className="min-w-0 flex-1">
        {tab === "perfil" && (
          <section>
            <h2 className="mb-6 text-xl font-semibold text-neutral-900 dark:text-neutral-100">Meu perfil</h2>
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300">Nome</label>
                <div className="flex gap-2">
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && saveName()}
                    className="flex-1 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <button
                    onClick={saveName}
                    disabled={nameSaving || name === user.name}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {nameSaved ? "Salvo!" : nameSaving ? "Salvando…" : "Salvar"}
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300">E-mail</label>
                <input
                  value={user.email}
                  disabled
                  className="w-full rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800"
                />
                <p className="mt-1 text-xs text-neutral-400">O e-mail não pode ser alterado.</p>
              </div>
            </div>
          </section>
        )}

        {tab === "workspace" && (
          <section>
            <h2 className="mb-6 text-xl font-semibold text-neutral-900 dark:text-neutral-100">Workspace</h2>
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300">Nome do workspace</label>
                <div className="flex gap-2">
                  <input
                    value={wsName}
                    onChange={(e) => setWsName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && saveWorkspace()}
                    disabled={!canManage}
                    className="flex-1 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 disabled:bg-neutral-50 disabled:text-neutral-500 dark:border-neutral-700 dark:bg-neutral-900 dark:disabled:bg-neutral-800"
                  />
                  {canManage && (
                    <button
                      onClick={saveWorkspace}
                      disabled={wsSaving || wsName === workspace.name}
                      className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {wsSaved ? "Salvo!" : wsSaving ? "Salvando…" : "Salvar"}
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300">Seu papel</label>
                <div className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-800">
                  {ROLE_ICONS[workspace.myRole]}
                  <span>{ROLE_LABELS[workspace.myRole]}</span>
                </div>
              </div>
            </div>
            {isOwner && (
              <OwnerActions
                workspace={workspace}
                people={members.filter((m) => m.role === "ADMIN" || m.role === "MEMBER").map((m) => ({ memberId: m.id, name: m.user.name, email: m.user.email }))}
                onTransferred={(memberId) =>
                  setMembers((prev) => prev.map((m) => (m.id === memberId ? { ...m, role: "OWNER" } : m.role === "OWNER" ? { ...m, role: "ADMIN" } : m)))
                }
              />
            )}
          </section>
        )}

        {tab === "membros" && (
          <section>
            <h2 className="mb-6 text-xl font-semibold text-neutral-900 dark:text-neutral-100">Membros</h2>

            {/* Invite */}
            {canManage && (
              <div className="mb-8 rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-700 dark:bg-neutral-800/50">
                <p className="mb-3 text-sm font-medium text-neutral-700 dark:text-neutral-300">Convidar membro</p>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && invite()}
                    placeholder="email@exemplo.com"
                    className="flex-1 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className="rounded-lg border border-neutral-200 bg-white px-2 py-2 text-sm outline-none dark:border-neutral-700 dark:bg-neutral-900"
                  >
                    <option value="ADMIN">Admin</option>
                    <option value="MEMBER">Membro</option>
                    <option value="GUEST">Convidado</option>
                  </select>
                  <button
                    onClick={invite}
                    disabled={inviting || !inviteEmail.trim()}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {inviting ? "Convidando…" : "Convidar"}
                  </button>
                </div>
                {inviteError && <p role="alert" className="mt-2 text-sm text-red-500">{inviteError}</p>}
                {inviteLink && (
                  <div role="status" className="mt-3 text-sm text-neutral-600 dark:text-neutral-300">
                    <p>Enviamos o convite por e-mail. A pessoa entra no workspace quando aceitar. Se o e-mail não chegar, mande este link, que vale por 7 dias:</p>
                    <input
                      readOnly
                      value={inviteLink}
                      aria-label="Link do convite"
                      onFocus={(e) => e.target.select()}
                      className="mt-2 w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-900"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Members list */}
            <div className="divide-y divide-neutral-100 rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-700">
              {members.map((m) => (
                <div key={m.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                    {m.user.name?.[0]?.toUpperCase() ?? "?"}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">{m.user.name}</p>
                    <p className="text-xs text-neutral-400 truncate">{m.user.email}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {canManage && m.role !== "OWNER" && m.user.id !== user.id ? (
                      <RoleSelect value={m.role} onChange={(r) => changeRole(m.id, r)} />
                    ) : (
                      <span className="flex items-center gap-1 text-xs text-neutral-500">
                        {ROLE_ICONS[m.role]}
                        {ROLE_LABELS[m.role]}
                      </span>
                    )}
                    {canManage && m.role !== "OWNER" && m.user.id !== user.id && (
                      <button
                        onClick={() => removeMember(m.id)}
                        className="rounded p-1 text-neutral-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {invites.length > 0 && (
              <>
                <h3 className="mb-2 mt-8 text-sm font-medium text-neutral-700 dark:text-neutral-300">Convites pendentes</h3>
                <ul className="divide-y divide-neutral-100 rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-700">
                  {invites.map((i) => (
                    <li key={i.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                      <span className="min-w-0 flex-1 truncate">{i.email}</span>
                      <span className="text-xs text-neutral-500">{ROLE_LABELS[i.role]}</span>
                      <button onClick={() => cancelInvite(i.id)} className="text-xs text-red-500 hover:underline">Cancelar</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        {tab === "resumo" && isOwner && (
          <section>
            <h2 className="mb-2 text-xl font-semibold text-neutral-900 dark:text-neutral-100">Resumo semanal por e-mail</h2>
            <p className="mb-6 text-sm text-neutral-500">
              No dia escolhido, às 8h, cada pessoa marcada recebe os cards em que é responsável neste workspace: os atrasados, os dos
              próximos 7 dias e os sem prazo. Quem não tem nada pendente não recebe. Para tirar um card do resumo, abra o card no quadro.
            </p>

            <label htmlFor="digest-day" className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300">Dia do envio</label>
            <select
              id="digest-day"
              value={digestDay ?? "off"}
              onChange={(e) => saveDigestDay(e.target.value === "off" ? null : Number(e.target.value))}
              className="mb-8 w-full max-w-xs rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-900"
            >
              {DIGEST_DAYS.map((label, day) => (
                <option key={day} value={day}>{label}</option>
              ))}
              <option value="off">Não enviar</option>
            </select>

            <p className="mb-2 text-sm font-medium text-neutral-700 dark:text-neutral-300">Quem recebe</p>
            <div className={clsx("divide-y divide-neutral-100 rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-700", digestDay === null && "opacity-50")}>
              {members.map((m) => (
                <label key={m.id} className="flex cursor-pointer items-center gap-3 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={m.receivesDigest ?? true}
                    disabled={digestDay === null}
                    onChange={(e) => setReceivesDigest(m.id, e.target.checked)}
                    aria-label={`${m.user.name} recebe o resumo`}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">{m.user.name}</span>
                    <span className="block truncate text-xs text-neutral-400">{m.user.email}</span>
                    {m.user.weeklyDigest === false && (
                      <span className="mt-0.5 block text-xs text-amber-600 dark:text-amber-400">
                        Desligou o resumo no Perfil e não vai receber
                      </span>
                    )}
                  </span>
                </label>
              ))}
            </div>
            {digestError && <p role="alert" className="mt-3 text-sm text-red-500">{digestError}</p>}
          </section>
        )}
      </div>
    </div>
  );
}

function RoleSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative flex items-center gap-1">
      {ROLE_ICONS[value]}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="appearance-none bg-transparent pr-4 text-xs text-neutral-600 outline-none dark:text-neutral-400 cursor-pointer"
      >
        <option value="ADMIN">Admin</option>
        <option value="MEMBER">Membro</option>
        <option value="GUEST">Convidado</option>
      </select>
      <ChevronDown className="pointer-events-none absolute right-0 h-3 w-3 text-neutral-400" />
    </div>
  );
}
