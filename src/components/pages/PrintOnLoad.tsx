"use client";

import { useEffect } from "react";
import { Printer } from "lucide-react";

/** Espera o texto e as imagens aparecerem e abre a janela de impressão, onde se escolhe "Salvar como PDF". */
export function PrintOnLoad({ hasText }: { hasText: boolean }) {
    useEffect(() => {
        let frame = 0;
        const started = performance.now();
        function ready() {
            if (hasText && !document.querySelector(".ProseMirror")) return false;
            return Array.from(document.images).every((img) => img.complete);
        }
        function check() {
            // Uma imagem que não carrega não pode travar a impressão.
            if (ready() || performance.now() - started > 8000) {
                frame = requestAnimationFrame(() => window.print());
                return;
            }
            frame = requestAnimationFrame(check);
        }
        frame = requestAnimationFrame(check);
        return () => cancelAnimationFrame(frame);
    }, [hasText]);

    return (
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-sm text-neutral-600 print:hidden">
            <span>Na janela de impressão, escolha <strong>Salvar como PDF</strong> no destino.</span>
            <button
                onClick={() => window.print()}
                className="flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-white hover:bg-neutral-700"
            >
                <Printer className="h-4 w-4" />
                Imprimir ou salvar PDF
            </button>
        </div>
    );
}
