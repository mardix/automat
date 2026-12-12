import { Z8Node } from "@/features/editor/nodes/Z8Node";
import { HTTP_REQUEST_DEFINITION, createNodeData, type NodeDefinition } from "@/lib/nodeDefinitions";
import { useFlowStore } from "@/stores/flowStore";
import { findNodeDefinition } from "@/stores/pluginStore";
import { useThemeStore } from "@/stores/themeStore";
import { useUIStore } from "@/stores/uiStore";
import type { Z8NodeData } from "@/types/flow";
import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  MiniMap,
  type Node,
  ReactFlow,
  type ReactFlowInstance,
} from "@xyflow/react";
import { NodePalette } from "../toolbar/NodePalette";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  CUSTOM_HTTP_NODE_DRAG_TYPE,
  useCustomHttpNodes,
} from "../CustomHttpNodes";

const nodeTypes = { z8node: Z8Node };

export function FlowCanvas() {
  const reactFlowRef = useRef<ReactFlowInstance<Node<Z8NodeData>, Edge> | null>(
    null,
  );

  const { nodes: customHttpNodes } = useCustomHttpNodes();
  const picker = useUIStore((s) => s.picker);
  const setPicker = useUIStore((s) => s.setPicker);
  const closeConfigPanel = useUIStore((s) => s.closeConfigPanel);
  const [addTrigger, setAddTrigger] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const theme = useThemeStore((state) => state.theme);
  const nodes = useFlowStore((s) => s.nodes);
  const edges = useFlowStore((s) => s.edges);
  const onNodesChange = useFlowStore((s) => s.onNodesChange);
  const onEdgesChange = useFlowStore((s) => s.onEdgesChange);
  const onConnect = useFlowStore((s) => s.onConnect);
  const addNode = useFlowStore((s) => s.addNode);
  const openConfigPanel = useUIStore((s) => s.openConfigPanel);

  const onInit = useCallback(
    (instance: ReactFlowInstance<Node<Z8NodeData>, Edge>) => {
      reactFlowRef.current = instance;
    },
    [],
  );

  const source = nodes.find((node) => node.id === picker?.nodeId);
  const sourcePort = source?.data.outputs.find((port) => port.id === picker?.portId);
  const accepts = (def: NodeDefinition) => sourcePort
    ? def.inputs.some((port) => port.type === sourcePort.type || port.type === "any" || sourcePort.type === "any")
    : def.category === "input";

  function pick(def: NodeDefinition, customId?: string) {
    const instance = reactFlowRef.current;
    const bounds = area.current?.getBoundingClientRect();
    if (!instance || !bounds || (picker && (!source || !sourcePort))) return;
    const custom = customHttpNodes.find((node) => node.id === customId);
    if (customId && !custom) return;
    const targetPort = def.inputs.find((port) =>
      sourcePort && (port.type === sourcePort.type || port.type === "any" || sourcePort.type === "any"));
    if (source && !targetPort) return;
    const position = source
      ? { x: source.position.x + (source.measured?.width ?? 200) + 100, y: source.position.y }
      : instance.screenToFlowPosition({ x: bounds.x + bounds.width / 2 - 90, y: bounds.y + bounds.height / 2 });
    const data = custom
      ? { ...createNodeData({ ...def, label: custom.name, defaultConfig: custom.config }),
          editableFields: custom.editable_fields, customHttpNodeId: custom.id }
      : createNodeData(def);
    const id = addNode(def.type, data, position);
    if (picker && targetPort) onConnect({
      source: picker.nodeId, sourceHandle: picker.portId,
      target: id, targetHandle: targetPort.id,
    });
    setPicker(null);
    setAddTrigger(false);
    openConfigPanel(id);
  }

  // Handle drop from palette
  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const instance = reactFlowRef.current;
      if (!instance) return;

      const customId = e.dataTransfer.getData(CUSTOM_HTTP_NODE_DRAG_TYPE);
      const position = instance.screenToFlowPosition({
        x: e.clientX,
        y: e.clientY,
      });
      if (customId) {
        const custom = customHttpNodes.find((node) => node.id === customId);
        if (!custom) return;
        const data = createNodeData({
          ...HTTP_REQUEST_DEFINITION,
          label: custom.name,
          defaultConfig: custom.config,
        });
        addNode(
          data.type,
          {
            ...data,
            editableFields: custom.editable_fields,
            customHttpNodeId: custom.id,
          },
          position,
        );
        return;
      }

      const nodeType = e.dataTransfer.getData("application/automat-node");
      const def = findNodeDefinition(nodeType);
      if (def) addNode(def.type, createNodeData(def), position);
    },
    [addNode, customHttpNodes],
  );

  // Open the inspector when a node is selected.
  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: { id: string }) => {
      openConfigPanel(node.id);
    },
    [openConfigPanel],
  );

  const defaultEdgeOptions = useMemo(
    () => ({
      animated: true,
      style: { stroke: "rgb(var(--ui-muted))", strokeWidth: 2 },
    }),
    [],
  );

  // Style error edges red + dashed, default edges stay normal
  const styledEdges = useMemo(
    () =>
      edges.map((edge) => {
        if (edge.sourceHandle === "error" || edge.sourceHandle === "reject") {
          return {
            ...edge,
            animated: false,
            style: {
              stroke: "#EF4444",
              strokeWidth: 2,
              strokeDasharray: "6 3",
            },
          };
        }
        return edge;
      }),
    [edges],
  );

  return (
    <div ref={area} className="relative min-h-0 min-w-0 flex-1">
      <ReactFlow
        nodes={nodes}
        edges={styledEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onInit={onInit}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onNodeClick={onNodeClick}
        onPaneClick={() => { closeConfigPanel(); setPicker(null); setAddTrigger(false); }}
        nodeTypes={nodeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        fitView={nodes.length === 0}
        snapToGrid
        snapGrid={[20, 20]}
        minZoom={0.1}
        maxZoom={4}
        deleteKeyCode={["Delete", "Backspace"]}
        colorMode={theme}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="var(--canvas-dots)"
        />
        <Controls showInteractive={false} />
        <MiniMap
          nodeColor="rgb(var(--ui-muted))"
          maskColor="var(--canvas-mask)"
          pannable
          zoomable
        />
      </ReactFlow>
      {nodes.length === 0 && !addTrigger && (
        <button type="button" onClick={() => setAddTrigger(true)} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-lg bg-accent-700 px-4 py-2.5 text-sm font-medium text-white shadow">
          + Add trigger
        </button>
      )}
      {(sourcePort || addTrigger) && (
        <div className="absolute right-3 top-3 z-40 flex max-h-[calc(100%_-_1.5rem)] flex-col overflow-hidden rounded-xl border border-ui-line bg-ui-panel shadow-xl" onKeyDown={(event) => {
          if (event.key === "Escape") { setPicker(null); setAddTrigger(false); }
        }}>
          <div className="flex items-center justify-between border-b border-ui-divider px-3 py-2 text-sm font-semibold">
            {sourcePort ? "Add next step" : "Add trigger"}
            <button type="button" aria-label="Close node picker" onClick={() => { setPicker(null); setAddTrigger(false); }}>×</button>
          </div>
          <div className="min-h-0 overflow-y-auto"><NodePalette key={picker?.portId ?? "trigger"} accepts={accepts} onPick={pick} /></div>
        </div>
      )}
    </div>
  );
}
