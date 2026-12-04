import { create } from "zustand";

export interface PageItem {
    id: string;
    title: string;
    icon?: string | null;
    favorite: boolean;
    archived: boolean;
    deleted: boolean;
    parentId?: string | null;
    updatedAt: string;
    _count: { children: number; blocks: number };
}

interface PagesStore {
    pages: PageItem[];
    loading: boolean;
    setPages: (pages: PageItem[]) => void;
    setLoading: (v: boolean) => void;
    addPage: (page: PageItem) => void;
    updatePage: (id: string, data: Partial<PageItem>) => void;
    removePage: (id: string) => void;
}

export const usePagesStore = create<PagesStore>((set) => ({
    pages: [],
    loading: false,
    setPages: (pages) => set({ pages }),
    setLoading: (loading) => set({ loading }),
    addPage: (page) => set((s) => ({ pages: [page, ...s.pages] })),
    updatePage: (id, data) =>
        set((s) => ({ pages: s.pages.map((p) => (p.id === id ? { ...p, ...data } : p)) })),
    removePage: (id) => set((s) => ({ pages: s.pages.filter((p) => p.id !== id) })),
}));
