import type { ReactNode } from "react";
import { Logo } from "@/components/ui/Logo";

export default function AuthLayout({ children }: { children: ReactNode }) {
    return (
        <div className="flex min-h-screen items-center justify-center bg-neutral-50 p-4 dark:bg-neutral-950">
            <div className="w-full max-w-sm">
            <div className="mb-8 text-center">
                <h1 className="flex flex-col items-center gap-2 text-2xl font-bold text-neutral-900 dark:text-neutral-100">
                    <Logo slogan className="h-24" />
                    Planno
                </h1>
            </div>
            <div className="rounded-2xl border border-neutral-200 bg-white p-8 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
                {children}
            </div>
            </div>
        </div>
    );
}
