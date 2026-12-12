import { flowsApi } from "@/api/flows";
import type { FlowFolder } from "@/lib/schemas";
import type { FlowSummary } from "@/types/flow";
import { create } from "zustand";

interface FlowListState {
  flows: FlowSummary[];
  folders: FlowFolder[];
  loading: boolean;
  error: string | null;

  fetchFlows: () => Promise<void>;
  createFlow: (name: string, description?: string) => Promise<string>;
  deleteFlow: (id: string) => Promise<void>;
  createFolder: (name: string) => Promise<string>;
  moveFlow: (id: string, folderId: string | null) => Promise<void>;
}

export const useFlowListStore = create<FlowListState>((set, get) => ({
  flows: [],
  folders: [],
  loading: true,
  error: null,

  fetchFlows: async () => {
    set({ loading: true, error: null });
    try {
      const res = await flowsApi.list();
      set({ flows: res.flows, folders: res.folders, loading: false });
    } catch (err) {
      set({ error: String(err), loading: false });
    }
  },

  createFlow: async (name, description) => {
    const res = await flowsApi.create({ name, description });
    await get().fetchFlows();
    return res.id;
  },

  createFolder: async (name) => {
    const folder = await flowsApi.createFolder(name);
    set((state) => ({
      folders: [...state.folders, folder].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    }));
    return folder.id;
  },

  moveFlow: async (id, folderId) => {
    await flowsApi.move(id, folderId);
    set((state) => ({
      flows: state.flows.map((flow) =>
        flow.id === id ? { ...flow, folder_id: folderId } : flow,
      ),
    }));
  },

  deleteFlow: async (id) => {
    await flowsApi.delete(id);
    set({ flows: get().flows.filter((f) => f.id !== id) });
  },
}));
