"use client";

import { useShallow } from "zustand/shallow";
import { usePagesStore } from "@/stores/pages";
import Link from "next/link";
import { FileText, Star } from "lucide-react";

export default function FavoritosPage() {
  const favorites = usePagesStore(
    useShallow((s) => s.pages.filter((p) => p.favorite && !p.archived && !p.deleted))
  );

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-8 py-8 sm:py-12">
      <div className="mb-8 flex items-center gap-3">
        <Star className="h-6 w-6 text-yellow-500" />
        <h1 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">Favoritos</h1>
      </div>

      {favorites.length === 0 ? (
        <p className="text-sm text-neutral-400">
          Nenhuma página marcada como favorita ainda. Abra uma página e clique na estrela para adicioná-la aqui.
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          {favorites.map((page) => (
            <Link
              key={page.id}
              href={`/paginas/${page.id}`}
              className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              {page.icon ? (
                <span className="text-base leading-none">{page.icon}</span>
              ) : (
                <FileText className="h-4 w-4 shrink-0 text-neutral-400" />
              )}
              <span className="flex-1 truncate text-neutral-800 dark:text-neutral-200">
                {page.title || "Sem título"}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
