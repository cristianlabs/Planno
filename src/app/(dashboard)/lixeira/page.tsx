"use client";

import { useEffect, useState } from "react";
import { Trash2, RotateCcw, X } from "lucide-react";
import { useShallow } from "zustand/shallow";
import { usePagesStore } from "@/stores/pages";
import { useWorkspaceStore } from "@/stores/workspace";
import { Button } from "@/components/ui/Button";
import { activityWhen } from "@/lib/card-history-text";
import type { TrashedCard } from "@/types/database";

interface CardTrash {
  workspaceId: string;
  cards: TrashedCard[];
  canPurge: boolean;
  failed?: boolean;
}

export default function LixeiraPage() {
  const { updatePage, removePage } = usePagesStore();
  const deletedPages = usePagesStore(useShallow((s) => s.pages.filter((p) => p.deleted)));
  const workspaceId = useWorkspaceStore((s) => s.currentWorkspace()?.id);
  const [trash, setTrash] = useState<CardTrash | null>(null);
  const [loading, setLoading] = useState<string | null>(null);

  // Restaurar ou apagar um quadro muda quais cards aparecem, por isso a lista é buscada de novo.
  const pagesKey = deletedPages.map((p) => p.id).join();
  useEffect(() => {
    if (!workspaceId) return;
    let current = true;
    fetch(`/api/trash?workspaceId=${workspaceId}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data) => { if (current) setTrash({ workspaceId, ...data }); })
      .catch(() => { if (current) setTrash({ workspaceId, cards: [], canPurge: false, failed: true }); });
    return () => { current = false; };
  }, [workspaceId, pagesKey]);

  // Ao trocar de workspace, a lista do anterior não fica na tela.
  const shown = trash?.workspaceId === workspaceId ? trash : null;
  const cards = shown?.cards ?? [];

  async function restore(id: string) {
    setLoading(id);
    const res = await fetch(`/api/pages/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deleted: false }),
    }).catch(() => null);
    if (res?.ok) updatePage(id, { deleted: false });
    else alert("Não foi possível restaurar a página.");
    setLoading(null);
  }

  async function deletePermanently(id: string) {
    if (!confirm("Excluir permanentemente? As subpáginas também serão excluídas. Esta ação não pode ser desfeita.")) return;
    setLoading(id);
    const res = await fetch(`/api/pages/${id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) removePage(id);
    else alert("Não foi possível excluir. Só proprietários e administradores podem excluir permanentemente.");
    setLoading(null);
  }

  async function changeCard(card: TrashedCard, method: "PATCH" | "DELETE") {
    if (method === "DELETE" && !confirm("Excluir este card permanentemente? Comentários, anexos, checklist e histórico também serão excluídos. Esta ação não pode ser desfeita.")) return;
    setLoading(card.id);
    const res = await fetch(`/api/databases/${card.databaseId}/rows/${card.id}/trash`, { method }).catch(() => null);
    if (res?.ok) setTrash((t) => t && { ...t, cards: t.cards.filter((c) => c.id !== card.id) });
    else alert(method === "PATCH" ? "Não foi possível restaurar o card." : "Não foi possível excluir o card.");
    setLoading(null);
  }

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-8 py-8 sm:py-12">
      <div className="mb-8 flex items-center gap-3">
        <Trash2 className="h-6 w-6 text-neutral-400" />
        <h1 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">Lixeira</h1>
      </div>

      {shown?.failed && <p className="mb-4 text-sm text-red-600">Não foi possível carregar os cards da lixeira. Recarregue a página.</p>}

      {deletedPages.length === 0 && cards.length === 0 && !shown?.failed && (
        <p className="text-sm text-neutral-400">{shown ? "A lixeira está vazia." : "Carregando…"}</p>
      )}

      {deletedPages.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-2 text-sm font-medium text-neutral-500">Páginas</h2>
          <div className="flex flex-col gap-1">
            {deletedPages.map((page) => (
              <TrashItem
                key={page.id}
                title={page.title}
                icon={page.icon}
                loading={loading === page.id}
                onRestore={() => restore(page.id)}
                onDelete={() => deletePermanently(page.id)}
              />
            ))}
          </div>
        </section>
      )}

      {shown && cards.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-medium text-neutral-500">Cards</h2>
          <div className="flex flex-col gap-1">
            {cards.map((card) => (
              <TrashItem
                key={card.id}
                title={card.title}
                detail={[card.page.title || "Sem título", card.deletedBy, activityWhen(card.deletedAt)].filter(Boolean).join(" · ")}
                loading={loading === card.id}
                onRestore={() => changeCard(card, "PATCH")}
                onDelete={shown.canPurge ? () => changeCard(card, "DELETE") : undefined}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

interface TrashItemProps {
  title: string;
  icon?: string | null;
  detail?: string;
  loading: boolean;
  onRestore: () => void;
  onDelete?: () => void;
}

function TrashItem({ title, icon, detail, loading, onRestore, onDelete }: TrashItemProps) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-neutral-200 px-3 py-2.5 dark:border-neutral-800">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-neutral-600 dark:text-neutral-400">
          {icon && <span className="mr-1.5">{icon}</span>}
          {title || "Sem título"}
        </p>
        {detail && <p className="truncate text-xs text-neutral-400">{detail}</p>}
      </div>
      <Button size="sm" variant="ghost" loading={loading} onClick={onRestore}>
        <RotateCcw className="h-3.5 w-3.5" />
        Restaurar
      </Button>
      {onDelete && (
        <Button size="sm" variant="danger" loading={loading} onClick={onDelete} aria-label="Excluir permanentemente" title="Excluir permanentemente">
          <X className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  );
}
