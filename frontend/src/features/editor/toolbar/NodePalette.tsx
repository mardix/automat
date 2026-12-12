import {
  HTTP_REQUEST_DEFINITION,
  NODE_CATEGORIES,
  NODE_DEFINITIONS,
  NODE_ICON_MAP,
  type NodeDefinition,
} from "@/lib/nodeDefinitions";
import { usePluginStore } from "@/stores/pluginStore";
import { CATEGORY_COLORS, type NodeCategory } from "@/types/flow";
import { Layers3, Plus, Search } from "lucide-react";
import { useCallback, useState } from "react";
import {
  CUSTOM_HTTP_NODE_DRAG_TYPE,
  useCustomHttpNodes,
} from "../CustomHttpNodes";
import { CreateCustomHttpNode } from "./CreateCustomHttpNode";

function PaletteNode({
  def,
  customId,
  onPick,
}: { def: NodeDefinition; customId?: string; onPick?: () => void }) {
  const Icon = NODE_ICON_MAP[def.icon];
  const color = CATEGORY_COLORS[def.category];

  const onDragStart = useCallback(
    (e: React.DragEvent) => {
      if (customId) {
        e.dataTransfer.setData(CUSTOM_HTTP_NODE_DRAG_TYPE, customId);
      } else {
        e.dataTransfer.setData("application/automat-node", def.type);
      }
      e.dataTransfer.effectAllowed = "move";
    },
    [customId, def.type],
  );

  return (
    <button
      type="button"
      onClick={onPick}
      draggable={!onPick}
      onDragStart={onDragStart}
      className="flex w-full items-center text-left gap-2.5 px-3 py-2 rounded-md cursor-grab
        hover:bg-ui-hover/50 transition-colors active:cursor-grabbing"
    >
      <div
        className="w-7 h-7 rounded flex items-center justify-center flex-shrink-0"
        style={{ backgroundColor: `${color}20` }}
      >
        {Icon && <Icon size={14} className="text-ui-secondary" />}
      </div>
      <div className="min-w-0">
        <div className="text-xs font-medium text-ui-text truncate">
          {def.label}
        </div>
        <div className="text-[10px] text-ui-subtle truncate">
          {def.description}
        </div>
      </div>
    </button>
  );
}

export function NodePalette({
  onPick,
  accepts,
}: {
  onPick?: (definition: NodeDefinition, customId?: string) => void;
  accepts?: (definition: NodeDefinition) => boolean;
} = {}) {
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const pluginDefinitions = usePluginStore((s) => s.definitions);
  const pluginStatus = usePluginStore((s) => s.status);
  const retryPlugins = usePluginStore((s) => s.load);

  const { nodes, loadFailed, retry } = useCustomHttpNodes();
  const searchTerm = search.toLowerCase();
  const customNodes = nodes.filter(
    (node) =>
      (accepts?.(HTTP_REQUEST_DEFINITION) ?? true) &&
      (node.name.toLowerCase().includes(searchTerm) ||
      "custom http request".includes(searchTerm)),
  );

  const filtered = [...NODE_DEFINITIONS, ...pluginDefinitions].filter(
    (d) =>
      (accepts?.(d) ?? true) &&
      (d.label.toLowerCase().includes(searchTerm) ||
      d.type.toLowerCase().includes(searchTerm) ||
      d.description.toLowerCase().includes(searchTerm)),
  );

  const grouped = NODE_CATEGORIES.map((cat) => ({
    ...cat,
    nodes: filtered.filter((d) => d.category === cat.id),
  })).filter((g) => g.nodes.length > 0);

  return (
    <div className={`w-[260px] bg-ui-panel border-r border-ui-line flex flex-col ${onPick ? "" : "h-full"}`}>
      {/* Header */}
      <div className="p-3 border-b border-ui-line">
        <div className="flex items-center gap-2 mb-3">
          <Layers3 size={16} className="text-ui-muted" aria-hidden />
          <span className="text-sm font-semibold text-ui-text">Nodes</span>
        </div>
        <div className="relative">
          <Search
            size={14}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ui-subtle"
          />
          <input
            aria-label="Search nodes"
            autoFocus={!!onPick}
            name="node-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search nodes..."
            className="w-full bg-ui-surface border border-ui-line rounded-md pl-8 pr-3 py-1.5
              text-xs text-ui-text placeholder-ui-subtle focus:outline-none focus:border-accent-500
              transition-colors"
          />
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-ui-line px-2 py-1.5 text-[11px] font-medium text-ui-secondary hover:bg-ui-hover"
        >
          <Plus size={13} /> Create API node
        </button>
      </div>

      {/* Node list */}
      <div className="flex-1 overflow-y-auto p-2 space-y-3">
        {customNodes.length > 0 && (
          <div>
            <h2 className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ui-subtle">
              Custom Nodes
            </h2>
            {customNodes.map((node) => (
              <PaletteNode
                key={node.id}
                customId={node.id}
                onPick={onPick && (() => onPick(HTTP_REQUEST_DEFINITION, node.id))}
                def={{
                  ...HTTP_REQUEST_DEFINITION,
                  label: node.name,
                  description: "Custom HTTP Request",
                }}
              />
            ))}
          </div>
        )}
        {loadFailed && (
          <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-[10px] text-ui-subtle">
            <span>Custom nodes unavailable</span>
            <button
              type="button"
              onClick={retry}
              className="text-accent-700 dark:text-accent-400 underline"
            >
              Retry
            </button>
          </div>
        )}
        {grouped.map((group) => (
          <div key={group.id}>
            <div className="flex items-center gap-2 px-2 py-1 mb-1">
              <div
                className="w-2 h-2 rounded-full"
                style={{
                  backgroundColor: CATEGORY_COLORS[group.id as NodeCategory],
                }}
              />
              <span className="text-[10px] font-semibold text-ui-subtle uppercase tracking-wider">
                {group.label}
              </span>
            </div>
            {group.nodes.map((def) => (
              <PaletteNode key={def.type} def={def} onPick={onPick && (() => onPick(def))} />
            ))}
          </div>
        ))}
        {grouped.length === 0 && customNodes.length === 0 && (
          <div className="text-center text-xs text-ui-subtle py-8">
            No nodes found
          </div>
        )}
        {pluginStatus === "error" && (
          <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-[10px] text-ui-subtle">
            <span>Plugins unavailable</span>
            <button
              type="button"
              onClick={() => void retryPlugins()}
              className="text-accent-700 dark:text-accent-400 hover:text-accent-800 dark:hover:text-accent-300 underline"
            >
              Retry
            </button>
          </div>
        )}
      </div>
      {createOpen && <CreateCustomHttpNode onClose={() => setCreateOpen(false)} />}
    </div>
  );
}
