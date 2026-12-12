import { type CustomHttpNode, customHttpNodesApi } from "@/api/customHttpNodes";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

interface CustomHttpNodesState {
  nodes: CustomHttpNode[];
  loadFailed: boolean;
  retry: () => void;
  save: (
    node: Parameters<typeof customHttpNodesApi.create>[0],
  ) => Promise<CustomHttpNode>;
}

export const CUSTOM_HTTP_NODE_DRAG_TYPE =
  "application/automat-custom-http-node";

const CustomHttpNodesContext = createContext<CustomHttpNodesState | null>(null);

function mergeNodes(current: CustomHttpNode[], incoming: CustomHttpNode[]) {
  const nodes = new Map(current.map((node) => [node.id, node]));
  for (const node of incoming) nodes.set(node.id, node);
  return [...nodes.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function CustomHttpNodesProvider({ children }: { children: ReactNode }) {
  const [nodes, setNodes] = useState<CustomHttpNode[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoadFailed(false);
    customHttpNodesApi.list(controller.signal).then(
      (loaded) => {
        if (!controller.signal.aborted) {
          setNodes((current) => mergeNodes(current, loaded));
        }
      },
      () => {
        if (!controller.signal.aborted) setLoadFailed(true);
      },
    );
  }, []);

  useEffect(() => {
    load();
    return () => request.current?.abort();
  }, [load]);

  return (
    <CustomHttpNodesContext.Provider
      value={{
        nodes,
        loadFailed,
        retry: load,
        save: async (input) => {
          const node = await customHttpNodesApi.create(input);
          setNodes((current) => mergeNodes(current, [node]));
          return node;
        },
      }}
    >
      {children}
    </CustomHttpNodesContext.Provider>
  );
}

export function useCustomHttpNodes() {
  const context = useContext(CustomHttpNodesContext);
  if (!context)
    throw new Error("Custom HTTP nodes require the editor provider");
  return context;
}
