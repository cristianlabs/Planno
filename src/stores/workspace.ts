import { create } from "zustand";
import { WORKSPACE_COOKIE } from "@/lib/workspace-cookie";

interface Workspace {
    id: string;
    name: string;
    icon?: string | null;
    role: string;
}

interface WorkspaceStore {
    workspaces: Workspace[];
    currentWorkspaceId: string | null;
    setWorkspaces: (ws: Workspace[]) => void;
    setCurrentWorkspace: (id: string) => void;
    currentWorkspace: () => Workspace | null;
}

function savedWorkspaceId() {
    return document.cookie.split("; ").find((c) => c.startsWith(`${WORKSPACE_COOKIE}=`))?.split("=")[1] ?? null;
}

export const useWorkspaceStore = create<WorkspaceStore>()((set, get) => ({
    workspaces: [],
    currentWorkspaceId: null,
    setWorkspaces: (workspaces) =>
        set((s) => ({ workspaces, currentWorkspaceId: s.currentWorkspaceId ?? savedWorkspaceId() })),
    setCurrentWorkspace: (id) => {
        document.cookie = `${WORKSPACE_COOKIE}=${id}; path=/; max-age=31536000; samesite=lax`;
        set({ currentWorkspaceId: id });
    },
    currentWorkspace: () => {
        const { workspaces, currentWorkspaceId } = get();
        return workspaces.find((w) => w.id === currentWorkspaceId) ?? workspaces[0] ?? null;
    },
}));
