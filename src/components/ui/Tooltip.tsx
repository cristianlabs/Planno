"use client";

import { useState, useRef, useEffect, type ReactNode } from "react";
import { clsx } from "clsx";

interface TooltipProps {
    content: string;
    children: ReactNode;
    side?: "top" | "bottom" | "left" | "right";
}

export function Tooltip({ content, children, side = "right" }: TooltipProps) {
    const [visible, setVisible] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!visible) return;
        const t = setTimeout(() => setVisible(false), 3000);
        return () => clearTimeout(t);
    }, [visible]);

    return (
        <div
            ref={ref}
            className="relative inline-flex"
            // No toque não há "passar por cima": a dica ficaria presa na tela depois do toque.
            onPointerEnter={(e) => { if (e.pointerType === "mouse") setVisible(true); }}
            onPointerLeave={() => setVisible(false)}
        >
            {children}
            {visible && (
                <div
                    className={clsx(
                        "pointer-events-none absolute z-50 whitespace-nowrap rounded-md bg-neutral-900 px-2 py-1 text-xs text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900",
                        {
                            "left-full top-1/2 ml-2 -translate-y-1/2": side === "right",
                            "right-full top-1/2 mr-2 -translate-y-1/2": side === "left",
                            "bottom-full left-1/2 mb-2 -translate-x-1/2": side === "top",
                            "top-full left-1/2 mt-2 -translate-x-1/2": side === "bottom",
                        }
                    )}
                >
                    {content}
                </div>
            )}
        </div>
    );
}
