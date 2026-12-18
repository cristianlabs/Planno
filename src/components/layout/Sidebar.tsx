"use client";

import { useEffect, useCallback, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
    Check,
    Home,
    Star,
    Trash2,
    Settings,
    Plus,
    ChevronDown,
    Search,
    CalendarDays, CheckSquare,
    LayoutGrid,
    LogOut,
    Menu,
    UserCircle,
} from "lucide-react";
import { clsx } from "clsx";
import { useSession, signOut } from "next-auth/react";
import { Avatar } from "@/components/ui/Avatar";
import { Logo } from "@/components/ui/Logo";
import { Popover } from "@/components/ui/Popover";
import { SidebarPageTree } from "./SidebarPageTree";
import { useWorkspaceStore } from "@/stores/workspace";
import { usePagesStore } from "@/stores/pages";
import { pausePush } from "@/lib/push-client";
import { ask, useLiveCheck } from "@/components/useLiveCheck";
import { NotificationBell } from "@/components/notifications/NotificationBell";

const CHECK_EVERY = 12_000;
/** Depois de uma mudança feita nesta tela, dá tempo de ela chegar ao servidor antes de buscar a lista. */
const SETTLE = 2_000;

const NAV_ITEMS = [
    { label: "Início", href: "/inicio", icon: Home },
    { label: "Minhas tarefas", href: "/tarefas", icon: CheckSquare },
    { label: "Páginas", href: "/paginas-workspace", icon: LayoutGrid },
    { label: "Favoritos", href: "/favoritos", icon: Star },
    { label: "Calendário", href: "/calendario", icon: CalendarDays },
    { label: "Lixeira", href: "/lixeira", icon: Trash2 },
    { label: "Perfil", href: "/perfil", icon: UserCircle },
    { label: "Configurações", href: "/configuracoes", icon: Settings },
];

declare global {
    interface Window { __openSearch?: () => void; }
}

export function Sidebar() {
    const pathname = usePathname();
    const router = useRouter();
    const { data: session } = useSession();
    const { currentWorkspace, workspaces, setWorkspaces, setCurrentWorkspace } = useWorkspaceStore();
    const { setPages, setLoading, addPage } = usePagesStore();

    const [menuOpen, setMenuOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);
    const [newWorkspace, setNewWorkspace] = useState("");
    const [userMenuOpen, setUserMenuOpen] = useState(false);
    const userMenuRef = useRef<HTMLDivElement>(null);

    // No celular, a barra é um menu. Ela guarda a tela em que foi aberta, então mudar de tela a fecha.
    const [openedAt, setOpenedAt] = useState<string | null>(null);
    const drawerOpen = openedAt === pathname;

    const workspace = currentWorkspace();

    useEffect(() => {
        fetch("/api/workspaces")
            .then((r) => r.json())
            .then((data) => {
                if (Array.isArray(data)) setWorkspaces(data);
            });
    }, [setWorkspaces]);

    /** Versão da lista recebida por último. null: a primeira busca do workspace ainda não terminou. */
    const listVersion = useRef<string | null>(null);

    const loadPages = useCallback(async (workspaceId: string) => {
        listVersion.current = null;
        setLoading(true);
        const res = await fetch(`/api/pages?workspaceId=${workspaceId}`).catch(() => null);
        const data = res?.ok ? await res.json().catch(() => null) : null;
        // Se o workspace mudou durante a busca, esta resposta já não serve.
        if (useWorkspaceStore.getState().currentWorkspace()?.id !== workspaceId) return;
        if (data) setPages(data);
        // Se falhou, a atualização ao vivo, logo abaixo, tenta de novo.
        listVersion.current = (data && res?.headers.get("X-List-Version")) ?? "";
        setLoading(false);
    }, [setPages, setLoading]);

    const lastChange = useRef(0);
    useEffect(() => usePagesStore.subscribe((now, before) => {
        if (now.pages !== before.pages) lastChange.current = Date.now();
    }), []);

    // Barra lateral ao vivo: páginas criadas, renomeadas, movidas para a lixeira ou arquivadas por
    // outras pessoas. Favoritos e Lixeira leem a mesma lista e acompanham.
    useLiveCheck(workspace?.id ?? "", CHECK_EVERY, async (isClosed) => {
        if (!workspace || listVersion.current === null || Date.now() - lastChange.current < SETTLE) return true;
        const changed = await ask({ kind: "pages", workspaceId: workspace.id, since: listVersion.current });
        if (changed !== true) return changed === false;
        if (isClosed() || listVersion.current === null || Date.now() - lastChange.current < SETTLE) return true;
        const before = usePagesStore.getState().pages;
        const query = new URLSearchParams({ workspaceId: workspace.id, since: listVersion.current });
        const res = await fetch(`/api/pages?${query}`).catch(() => null);
        if (res?.status === 204) return true;
        const data = res?.ok ? await res.json().catch(() => null) : null;
        if (!data) return false;
        // Algo mudou nesta tela enquanto buscava: a resposta pode estar velha, e a próxima resolve.
        if (isClosed() || usePagesStore.getState().pages !== before) return true;
        setPages(data);
        listVersion.current = res?.headers.get("X-List-Version") ?? "";
        return true;
    });

    useEffect(() => {
        if (workspace?.id) loadPages(workspace.id);
    }, [workspace?.id, loadPages]);

    function switchWorkspace(id: string) {
        setMenuOpen(false);
        if (id === workspace?.id) return;
        setCurrentWorkspace(id);
        // A página aberta é do workspace anterior; as outras telas só precisam se atualizar.
        if (pathname.startsWith("/paginas/")) router.push("/paginas-workspace");
        else router.refresh();
    }

    async function createWorkspace(e: React.FormEvent) {
        e.preventDefault();
        const name = newWorkspace.trim();
        if (!name) return;
        setNewWorkspace("");
        const res = await fetch("/api/workspaces", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
        }).catch(() => null);
        if (!res?.ok) {
            setNewWorkspace(name);
            return alert("Não foi possível criar o workspace.");
        }
        const created = await res.json();
        setWorkspaces([...workspaces, { ...created, role: "OWNER" }]);
        switchWorkspace(created.id);
    }

    async function handleNewPage(parentId?: string) {
        if (!workspace) return;
        const res = await fetch("/api/pages", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ workspaceId: workspace.id, parentId }),
        });
        if (res.ok) {
            const page = await res.json();
            addPage({ ...page, deleted: false, _count: { children: 0, blocks: 0 } });
            router.push(`/paginas/${page.id}`);
        }
    }

    function openSearch() {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }));
    }

    return (
        <>
        <header className="flex shrink-0 items-center gap-1 border-b border-neutral-200 bg-neutral-50 p-2 md:hidden dark:border-neutral-800 dark:bg-neutral-900">
            <button onClick={() => setOpenedAt(pathname)} aria-label="Abrir menu" aria-expanded={drawerOpen} className="rounded-lg p-2">
                <Menu className="h-5 w-5" />
            </button>
            <span className="flex-1 truncate text-sm font-semibold">{workspace?.name ?? "Litto Planno"}</span>
            <button onClick={openSearch} aria-label="Buscar" className="rounded-lg p-2">
                <Search className="h-5 w-5" />
            </button>
        </header>
        {drawerOpen && <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setOpenedAt(null)} />}
        <aside
            onClick={(e) => { if ((e.target as Element).closest("a")) setOpenedAt(null); }}
            className={clsx(
                "fixed inset-y-0 left-0 z-40 flex w-72 shrink-0 flex-col border-r border-neutral-200 bg-neutral-50 transition-[translate,visibility] md:visible md:static md:h-full md:w-60 md:translate-x-0 dark:border-neutral-800 dark:bg-neutral-900",
                !drawerOpen && "invisible -translate-x-full"
            )}
        >
            <Link href="/inicio" className="flex items-end gap-1.5 px-4 pt-4 pb-2 text-sm leading-none font-semibold">
                <Logo className="h-6" />
                Planno
            </Link>
            <div ref={menuRef} className="border-b border-neutral-200 dark:border-neutral-800">
                <button
                    onClick={() => setMenuOpen((v) => !v)}
                    aria-label="Trocar de workspace"
                    aria-expanded={menuOpen}
                    className="flex w-full items-center gap-2 px-3 py-3 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                    <WorkspaceIcon workspace={workspace} />
                    <span className="flex-1 truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                        {workspace?.name ?? "Litto Planno"}
                    </span>
                    <ChevronDown className="h-4 w-4 text-neutral-400" />
                </button>

                {menuOpen && (
                    <Popover anchorRef={menuRef} onClose={() => setMenuOpen(false)} className="w-60 p-1">
                        {workspaces.map((w) => (
                            <button
                                key={w.id}
                                onClick={() => switchWorkspace(w.id)}
                                aria-current={w.id === workspace?.id}
                                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            >
                                <WorkspaceIcon workspace={w} />
                                <span className="flex-1 truncate">{w.name}</span>
                                {w.id === workspace?.id && <Check className="h-4 w-4 text-blue-600" />}
                            </button>
                        ))}
                        <form onSubmit={createWorkspace} className="mt-1 flex items-center gap-1 border-t border-neutral-100 pt-1 dark:border-neutral-800">
                            <input
                                value={newWorkspace}
                                onChange={(e) => setNewWorkspace(e.target.value)}
                                placeholder="Novo workspace"
                                aria-label="Nome do novo workspace"
                                className="min-w-0 flex-1 rounded-lg bg-transparent px-2 py-1.5 text-sm outline-none"
                            />
                            <button
                                disabled={!newWorkspace.trim()}
                                aria-label="Criar workspace"
                                className="rounded-lg p-1.5 text-blue-600 hover:bg-neutral-100 disabled:text-neutral-300 dark:hover:bg-neutral-800"
                            >
                                <Plus className="h-4 w-4" />
                            </button>
                        </form>
                    </Popover>
                )}
            </div>

            {/* Nav */}
            <nav className="flex flex-col gap-0.5 p-2">
                {NAV_ITEMS.map(({ label, href, icon: Icon }) => (
                    <Link
                        key={href}
                        href={href}
                        className={clsx(
                            "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
                            pathname === href
                                ? "bg-neutral-200 font-medium text-neutral-900 dark:bg-neutral-700 dark:text-neutral-100"
                                : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
                        )}
                    >
                        <Icon className="h-4 w-4" />
                        {label}
                    </Link>
                ))}
            </nav>

            {}
            <button
                onClick={openSearch}
                className="mx-2 mb-1 flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
            >
                <Search className="h-4 w-4" />
                <span className="flex-1 text-left">Buscar…</span>
                <kbd className="rounded bg-neutral-200 px-1 py-0.5 text-[10px] dark:bg-neutral-700">⌘K</kbd>
            </button>

            <div className="mx-2 my-1 border-t border-neutral-200 dark:border-neutral-800" />

            {}
            <div className="flex flex-col flex-1 overflow-y-auto p-2">
                <div className="mb-1 flex items-center justify-between px-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-neutral-400">
                        Páginas
                    </span>
                    <button
                        onClick={() => handleNewPage()}
                        className="rounded p-0.5 text-neutral-400 hover:bg-neutral-200 hover:text-neutral-700 dark:hover:bg-neutral-700 dark:hover:text-neutral-200"
                    >
                        <Plus className="h-3.5 w-3.5" />
                    </button>
                </div>

                <SidebarPageTree onNewPage={handleNewPage} />
            </div>

            {/* User */}
            {session?.user && (
                <div className="border-t border-neutral-200 p-2 dark:border-neutral-800">
                    <div ref={userMenuRef} className="flex items-center gap-1">
                        <button
                            onClick={() => setUserMenuOpen((v) => !v)}
                            aria-expanded={userMenuOpen}
                            className="flex flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
                        >
                            <Avatar name={session.user.name ?? "U"} src={session.user.image} color={session.user.avatarColor} size="sm" />
                            <span className="flex-1 truncate text-left">{session.user.name}</span>
                        </button>
                        <NotificationBell />
                    </div>
                    {userMenuOpen && (
                        <Popover anchorRef={userMenuRef} onClose={() => setUserMenuOpen(false)} className="w-56 p-1">
                            <Link
                                href="/perfil"
                                onClick={() => setUserMenuOpen(false)}
                                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            >
                                <UserCircle className="h-4 w-4 text-neutral-500" />
                                Meu perfil
                            </Link>
                            <button
                                onClick={() => pausePush().catch(() => {}).finally(() => signOut({ callbackUrl: "/login" }))}
                                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            >
                                <LogOut className="h-4 w-4 text-neutral-500" />
                                Sair
                            </button>
                        </Popover>
                    )}
                </div>
            )}
        </aside>
        </>
    );
}

function WorkspaceIcon({ workspace }: { workspace: { name: string; icon?: string | null } | null }) {
    return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-blue-600 text-xs font-bold text-white">
            {workspace?.icon ?? workspace?.name[0]?.toUpperCase() ?? "L"}
        </span>
    );
}
