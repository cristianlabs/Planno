"use client";

import { useState } from "react";
import { Trash2, RotateCcw, X } from "lucide-react";
import { useShallow } from "zustand/shallow";
import { usePagesStore } from "@/stores/pages";
import { Button } from "@/components/ui/Button";

export default function LixeiraPage() {
  const { updatePage, removePage } = usePagesStore();
  const deletedPages = usePagesStore(useShallow((s) => s.pages.filter((p) => p.deleted)));
  const [loading, setLoading] = useState<string | null>(null);

  async function restore(id: string) {
    setLoading(id);
    const res = await fetch(`/api/pages/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deleted: false }),
    });
    if (res.ok) updatePage(id, { deleted: false });
    else alert("Não foi possível restaurar a página.");
    setLoading(null);
  }

  async function deletePermanently(id: string) {
    if (!confirm("Excluir permanentemente? As subpáginas também serão excluídas. Esta ação não pode ser desfeita.")) return;
    setLoading(id);
    const res = await fetch(`/api/pages/${id}`, { method: "DELETE" });
    if (res.ok) removePage(id);
    else alert("Não foi possível excluir. Só proprietários e administradores podem excluir permanentemente.");
    setLoading(null);
  }

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-8 py-8 sm:py-12">
      <div className="mb-8 flex items-center gap-3">
        <Trash2 className="h-6 w-6 text-neutral-400" />
        <h1 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">Lixeira</h1>
      </div>

      {deletedPages.length === 0 ? (
        <p className="text-sm text-neutral-400">A lixeira está vazia.</p>
      ) : (
        <div className="flex flex-col gap-1">
          {deletedPages.map((page) => (
            <div
              key={page.id}
              className="flex items-center gap-3 rounded-lg border border-neutral-200 px-3 py-2.5 dark:border-neutral-800"
            >
              <span className="flex-1 truncate text-sm text-neutral-600 dark:text-neutral-400">
                {page.icon && <span className="mr-1.5">{page.icon}</span>}
                {page.title || "Sem título"}
              </span>
              <Button
                size="sm"
                variant="ghost"
                loading={loading === page.id}
                onClick={() => restore(page.id)}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restaurar
              </Button>
              <Button
                size="sm"
                variant="danger"
                loading={loading === page.id}
                onClick={() => deletePermanently(page.id)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
