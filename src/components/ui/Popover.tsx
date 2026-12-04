"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { clsx } from "clsx";

interface PopoverProps {
    anchorRef: RefObject<HTMLElement | null>;
    onClose: () => void;
    className?: string;
    children: ReactNode;
}

const GAP = 4;

/** Menu flutuante fora da árvore da página, para não ser cortado por áreas com rolagem. */
export function Popover({ anchorRef, onClose, className, children }: PopoverProps) {
    const panelRef = useRef<HTMLDivElement>(null);
    const onCloseRef = useRef(onClose);

    useEffect(() => { onCloseRef.current = onClose; });

    useLayoutEffect(() => {
        function place() {
            const anchor = anchorRef.current?.getBoundingClientRect();
            const panel = panelRef.current;
            if (!anchor || !panel) return;
            const { offsetWidth: width, offsetHeight: height } = panel;
            const fitsBelow = anchor.bottom + GAP + height <= window.innerHeight;
            const top = fitsBelow ? anchor.bottom + GAP : anchor.top - GAP - height;
            panel.style.top = `${Math.max(GAP, top)}px`;
            panel.style.left = `${Math.max(GAP, Math.min(anchor.left, window.innerWidth - width - GAP))}px`;
        }
        place();
        const observer = new ResizeObserver(place);
        if (panelRef.current) observer.observe(panelRef.current);
        window.addEventListener("resize", place);
        window.addEventListener("scroll", place, true);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", place);
            window.removeEventListener("scroll", place, true);
        };
    }, [anchorRef]);

    useEffect(() => {
        function onMouseDown(e: MouseEvent) {
            const target = e.target as Node;
            if (!panelRef.current?.contains(target) && !anchorRef.current?.contains(target)) onCloseRef.current();
        }
        function onKeyDown(e: KeyboardEvent) {
            if (e.key !== "Escape") return;
            e.preventDefault();
            onCloseRef.current();
        }
        document.addEventListener("mousedown", onMouseDown);
        document.addEventListener("keydown", onKeyDown, true);
        return () => {
            document.removeEventListener("mousedown", onMouseDown);
            document.removeEventListener("keydown", onKeyDown, true);
        };
    }, [anchorRef]);

    return createPortal(
        <div
            ref={panelRef}
            className={clsx(
                "fixed z-50 max-h-[80vh] overflow-y-auto rounded-xl border border-neutral-200 bg-white text-neutral-900 shadow-lg dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100",
                className
            )}
        >
            {children}
        </div>,
        document.body
    );
}
