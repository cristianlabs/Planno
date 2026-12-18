"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useWorkspaceStore } from "@/stores/workspace";

interface Props {
  workspace: { id: string; name: string; deleteAt: string | null };
  /** Quem pode receber o workspace. */
  people: { memberId: string; name: string; email: string }[];
  onTransferred: (memberId: string) => void;
}

/** O que só o proprietário faz com o workspace: passar para outra pessoa e excluir. */
export function OwnerActions({ workspace, people, onTransferred }: Props) {
  const router = useRouter();
  const updateWorkspace = useWorkspaceStore((s) => s.updateWorkspace);
  const [open, setOpen] = useState<"transfer" | "delete" | null>(null);
  const [deleteAt, setDeleteAt] = useState(workspace.deleteAt);
  const [memberId, setMemberId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function show(next: typeof open) {
    setOpen(next);
    setPassword("");
    setError("");
  }

  async function request(method: string, path: string, body?: object) {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/workspaces/${workspace.id}/${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(false);
    if (res?.ok && data) return data;
    setError(data?.error ?? "Não foi possível concluir. Tente de novo.");
    return null;
  }

  async function transfer(e: React.FormEvent) {
    e.preventDefault();
    if (!(await request("POST", "transfer", { memberId, password }))) return;
    updateWorkspace(workspace.id, { role: "ADMIN" });
    onTransferred(memberId);
    // Busca de novo o papel de quem acabou de passar o workspace adiante.
    router.refresh();
  }

  async function scheduleDeletion(e: React.FormEvent) {
    e.preventDefault();
    const data = await request("POST", "deletion", { password });
    if (!data) return;
    setDeleteAt(data.deleteAt);
    updateWorkspace(workspace.id, { deleteAt: data.deleteAt });
    show(null);
  }

  async function cancelDeletion() {
    if (!(await request("DELETE", "deletion"))) return;
    setDeleteAt(null);
    updateWorkspace(workspace.id, { deleteAt: null });
  }

  const passwordField = (
    <Input label="Sua senha" id="owner-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
  );
  const problem = error && (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-400">{error}</p>
  );

  return (
    <div className="mt-10 divide-y divide-neutral-100 rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-700">
      <div className="p-4">
        <h3 className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Transferir o workspace</h3>
        <p className="mt-1 mb-3 text-sm text-neutral-500">
          Outra pessoa passa a ser a proprietária, e você continua como administrador. Só ela poderá devolver.
        </p>
        {people.length === 0 ? (
          <p className="text-sm text-neutral-500">Para transferir, antes convide alguém como administrador ou membro.</p>
        ) : open !== "transfer" ? (
          <Button variant="outline" onClick={() => show("transfer")}>Transferir</Button>
        ) : (
          <form onSubmit={transfer} className="flex max-w-sm flex-col gap-4">
            <div>
              <label htmlFor="new-owner" className="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-300">Novo proprietário</label>
              <select
                id="new-owner"
                required
                value={memberId}
                onChange={(e) => setMemberId(e.target.value)}
                className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-900"
              >
                <option value="">Escolha…</option>
                {people.map((p) => <option key={p.memberId} value={p.memberId}>{p.name} ({p.email})</option>)}
              </select>
            </div>
            {passwordField}
            {problem}
            <div className="flex gap-2">
              <Button type="submit" loading={busy}>Transferir</Button>
              <Button type="button" variant="ghost" onClick={() => show(null)}>Cancelar</Button>
            </div>
          </form>
        )}
      </div>

      <div className="p-4">
        <h3 className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Excluir o workspace</h3>
        {deleteAt ? (
          <>
            <p role="status" className="mt-1 mb-3 text-sm text-red-700 dark:text-red-400">
              Será apagado em {new Date(deleteAt).toLocaleDateString("pt-BR")}. Até lá, tudo continua funcionando.
            </p>
            {open === null && problem && <div className="mb-3">{problem}</div>}
            <Button variant="outline" loading={busy && open === null} onClick={() => { show(null); cancelDeletion(); }}>Desistir da exclusão</Button>
          </>
        ) : (
          <>
            <p className="mt-1 mb-3 text-sm text-neutral-500">
              Apaga para sempre as páginas, os quadros, os eventos e os anexos, para todos os membros. Você tem 7 dias para desistir, e todos são avisados por e-mail.
            </p>
            {open !== "delete" ? (
              <Button variant="outline" onClick={() => show("delete")} className="text-red-600 dark:text-red-400">Excluir workspace</Button>
            ) : (
              <form onSubmit={scheduleDeletion} className="flex max-w-sm flex-col gap-4">
                {passwordField}
                {problem}
                <div className="flex gap-2">
                  <Button type="submit" variant="danger" loading={busy}>Excluir em 7 dias</Button>
                  <Button type="button" variant="ghost" onClick={() => show(null)}>Cancelar</Button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
