import { flowsApi } from "@/api/flows";
import { ConsoleNav } from "@/components/layout/ConsoleNav";
import { Header } from "@/components/layout/Header";
import { useEngineSocket, useEngineStore } from "@/hooks/useEngineSocket";
import { useFlowStore } from "@/stores/flowStore";
import { findNodeDefinition, usePluginStore } from "@/stores/pluginStore";
import { useUIStore } from "@/stores/uiStore";
import type { Z8NodeData } from "@/types/flow";
import {
  type Edge,
  type Node,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import { useCallback, useEffect } from "react";
import { useParams } from "react-router-dom";
import { CustomHttpNodesProvider } from "./CustomHttpNodes";
import { FlowCanvas } from "./canvas/FlowCanvas";
import { ConfigPanel } from "./panels/ConfigPanel";
import { ExecutionLog } from "./panels/ExecutionLog";
import { NodePalette } from "./toolbar/NodePalette";

/** Inner component that has access to ReactFlow context for Ctrl+S */
function EditorInner() {
  const { id } = useParams<{ id: string }>();
  const setFlow = useFlowStore((s) => s.setFlow);
  const setLoadError = useFlowStore((s) => s.setLoadError);
  const saveFlow = useFlowStore((s) => s.saveFlow);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const reactFlow = useReactFlow();

  // Load flow from backend (including saved canvas state). Plugin nodes are
  // loaded first so saved plugin nodes can be enriched like built-ins.
  // Enrich nodes with inputs/outputs from the node definitions if missing
  useEffect(() => {
    if (!id) return;
    useUIStore.getState().closeConfigPanel();
    useUIStore.getState().setPicker(null);
    let cancelled = false;
    usePluginStore
      .getState()
      .load()
      .then(() => flowsApi.get(id))
      .then((flow) => {
        if (cancelled) return;
        const rawNodes = (flow.canvas_nodes ?? []) as Node<Z8NodeData>[];
        const nodes = rawNodes.map((node) => {
          const data = node.data;
          const nodeType =
            data.type ?? ((data as Record<string, unknown>).nodeType as string);
          // If inputs/outputs are missing, look them up from the definitions
          if (nodeType && (!data.inputs?.length || !data.outputs?.length)) {
            const def = findNodeDefinition(nodeType);
            if (def) {
              return {
                ...node,
                data: {
                  ...data,
                  inputs: data.inputs?.length ? data.inputs : def.inputs,
                  outputs: data.outputs?.length ? data.outputs : def.outputs,
                  category: data.category ?? def.category,
                  icon: data.icon ?? def.icon,
                },
              };
            }
          }
          return node;
        });
        const edges = (flow.canvas_edges ?? []) as Edge[];
        setFlow(flow.id, flow.name, nodes, edges);
        useEngineStore.getState().setNodeMap(flow.node_map ?? {});
        useFlowStore.getState().setDeployed(flow.deployed === true);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // A malformed flow response (e.g. failed runtime validation) or a
        // network failure lands here. Log it and surface via loadError instead
        // of leaving the editor silently stuck on an empty canvas.
        console.error("Failed to load flow:", err);
        const message =
          err instanceof Error ? err.message : "Failed to load flow";
        setLoadError(message);
      });
    return () => { cancelled = true; };
  }, [id, setFlow, setLoadError]);

  // Ctrl+S / Cmd+S keyboard shortcut
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        const { dirty } = useFlowStore.getState();
        if (dirty) {
          saveFlow(reactFlow.getViewport());
        }
      }
    },
    [saveFlow, reactFlow],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  // Connect to WebSocket for engine events
  useEngineSocket();

  return (
    <div className="h-screen flex flex-col">
      <ConsoleNav />
      <Header />
      <div className="flex items-center border-b border-ui-divider bg-ui-panel px-3 py-1">
        <button type="button" aria-expanded={sidebarOpen} onClick={toggleSidebar} className="rounded-md px-2.5 py-1 text-xs font-medium text-ui-secondary hover:bg-ui-hover">
          {sidebarOpen ? "Hide node library" : "Node library"}
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && <NodePalette />}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <FlowCanvas />
          <ExecutionLog />
        </div>
        <ConfigPanel />
      </div>
    </div>
  );
}

export function EditorPage() {
  return (
    <ReactFlowProvider>
      <CustomHttpNodesProvider>
        <EditorInner />
      </CustomHttpNodesProvider>
    </ReactFlowProvider>
  );
}
