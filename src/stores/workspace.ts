import { create } from "zustand";
import { persist } from "zustand/middleware";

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

export const useWorkspaceStore = create<WorkspaceStore>()(
    persist(
        (set, get) => ({
            workspaces: [],
            currentWorkspaceId: null,
            setWorkspaces: (workspaces) => set({ workspaces }),
            setCurrentWorkspace: (id) => set({ currentWorkspaceId: id }),
            currentWorkspace: () => {
                const { workspaces, currentWorkspaceId } = get();
                return workspaces.find((w) => w.id === currentWorkspaceId) ?? workspaces[0] ?? null;
            },
        }),
        {
            name: "taskflow-current-workspace",
            partialize: (s) => ({ currentWorkspaceId: s.currentWorkspaceId }),
        }
    )
);
