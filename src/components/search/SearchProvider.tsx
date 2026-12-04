"use client";

import { useState, useEffect } from "react";
import { SearchModal } from "./SearchModal";

export function SearchProvider({ children }: { children: React.ReactNode }) {
    const [open, setOpen] = useState(false);

    useEffect(() => {
        function handler(e: KeyboardEvent) {
            if ((e.metaKey || e.ctrlKey) && e.key === "k") {
                e.preventDefault();
                setOpen((v) => !v);
            }
        }
        document.addEventListener("keydown", handler);
        return () => document.removeEventListener("keydown", handler);
    }, []);

    return (
        <>
            {children}
            <SearchModal open={open} onClose={() => setOpen(false)} />
        </>
    );
}
