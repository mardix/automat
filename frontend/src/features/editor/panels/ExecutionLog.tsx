import { useReactFlow } from "@xyflow/react";
import { api } from "@/api/client";
import { useFlowStore } from "@/stores/flowStore";
import { useUIStore } from "@/stores/uiStore";
import { useEngineStore } from "@/hooks/useEngineSocket";
import type { EngineEvent, NodeInfo } from "@/hooks/useEngineSocket";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Globe,
  MessageSquare,
  Play,
  SkipForward,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

type ResolveFn = (id: string) => NodeInfo | undefined;

interface EventDisplay {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  color: string;
  label: string;
  detail: (event: EngineEvent, resolve: ResolveFn) => string;
}

/** Extract payload data from an event (if any). */
function getEventPayload(event: EngineEvent): unknown | undefined {
  if (event.type === "node_completed" && event.output != null)
    return event.output;
  if (event.type === "message_sent" && event.payload != null)
    return event.payload;
  return undefined;
}

/** Format a JSON value as a compact preview string (single line, max ~120 chars). */
function formatPreview(value: unknown): string {
  if (value == null) return "";
  try {
    const s = JSON.stringify(value);
    return s.length > 120 ? `${s.substring(0, 117)}...` : s;
  } catch {
    return String(value);
  }
}

const EVENT_CONFIG: Record<string, EventDisplay> = {
  routes_registered: {
    icon: Globe,
    color: "text-purple-700 dark:text-purple-400",
    label: "ROUTES",
    detail: (e, _r) => {
      const routes = (e as unknown as Record<string, unknown>).routes as
        | string
        | undefined;
      return routes
        ? `Registered endpoints:\n${routes}`
        : "No routes registered";
    },
  },
  flow_started: {
    icon: Play,
    color: "text-blue-700 dark:text-blue-400",
    label: "FLOW START",
    detail: (_e, _r) => "Flow execution started",
  },
  flow_completed: {
    icon: CheckCircle2,
    color: "text-green-700 dark:text-green-400",
    label: "FLOW DONE",
    detail: (e, _r) =>
      `Flow completed successfully${e.duration_ms != null ? ` in ${e.duration_ms}ms` : ""}`,
  },
  flow_error: {
    icon: XCircle,
    color: "text-red-700 dark:text-red-400",
    label: "FLOW ERROR",
    detail: (e, _r) => `Flow failed: ${e.error ?? "Unknown error"}`,
  },
  flow_stopped: {
    icon: XCircle,
    color: "text-amber-700 dark:text-amber-400",
    label: "FLOW STOPPED",
    detail: (e, _r) =>
      `Flow stopped${e.duration_ms != null ? ` after ${e.duration_ms}ms` : ""}`,
  },
  node_started: {
    icon: Zap,
    color: "text-cyan-700 dark:text-cyan-400",
    label: "NODE START",
    detail: (e, resolve) => {
      const info = e.node_id ? resolve(e.node_id) : undefined;
      return info
        ? `Executing "${info.label}" (${info.nodeType})`
        : `Executing node ${e.node_id?.substring(0, 8) ?? "?"}`;
    },
  },
  node_completed: {
    icon: CheckCircle2,
    color: "text-emerald-700 dark:text-emerald-400",
    label: "NODE DONE",
    detail: (e, resolve) => {
      const info = e.node_id ? resolve(e.node_id) : undefined;
      const dur =
        e.duration_us != null
          ? ` - ${(e.duration_us / 1000).toFixed(1)}ms`
          : "";
      return info
        ? `"${info.label}" completed${dur}`
        : `Node ${e.node_id?.substring(0, 8) ?? "?"} completed${dur}`;
    },
  },
  node_skipped: {
    icon: SkipForward,
    color: "text-ui-subtle",
    label: "SKIPPED",
    detail: (e, resolve) => {
      const info = e.node_id ? resolve(e.node_id) : undefined;
      return info
        ? `"${info.label}" skipped (inactive branch)`
        : `Node ${e.node_id?.substring(0, 8) ?? "?"} skipped`;
    },
  },
  node_error: {
    icon: XCircle,
    color: "text-red-700 dark:text-red-400",
    label: "NODE ERROR",
    detail: (e, resolve) => {
      const info = e.node_id ? resolve(e.node_id) : undefined;
      const name = info
        ? `"${info.label}"`
        : `Node ${e.node_id?.substring(0, 8) ?? "?"}`;
      return `${name} failed: ${e.error ?? "Unknown error"}`;
    },
  },
  message_sent: {
    icon: ArrowRight,
    color: "text-ui-muted",
    label: "MSG SENT",
    detail: (e, resolve) => {
      const from = e.from_node ? resolve(e.from_node) : undefined;
      const to = e.to_node ? resolve(e.to_node) : undefined;
      const fromName = from?.label ?? e.from_node?.substring(0, 8) ?? "?";
      const toName = to?.label ?? e.to_node?.substring(0, 8) ?? "?";
      return `${fromName} → ${toName}`;
    },
  },
  stream_chunk: {
    icon: MessageSquare,
    color: "text-purple-700 dark:text-purple-400",
    label: "STREAM",
    detail: (e, resolve) => {
      const info = e.node_id ? resolve(e.node_id) : undefined;
      if (e.done) {
        return info
          ? `"${info.label}" finished streaming`
          : "Streaming finished";
      }
      return info ? `"${info.label}" streaming...` : "Streaming...";
    },
  },
};

const DEFAULT_EVENT: EventDisplay = {
  icon: AlertTriangle,
  color: "text-ui-subtle",
  label: "EVENT",
  detail: (e) => e.type,
};

/** A single log row - expandable if it has payload data. */
function LogEntry({
  entry,
  resolve,
}: {
  entry: { id: number; timestamp: Date; event: EngineEvent };
  resolve: ResolveFn;
}) {
  const [open, setOpen] = useState(false);
  const cfg = EVENT_CONFIG[entry.event.type] ?? DEFAULT_EVENT;
  const Icon = cfg.icon;
  const detail = cfg.detail(entry.event, resolve);
  const payload = getEventPayload(entry.event);
  const hasPayload = payload != null;
  const time = entry.timestamp.toLocaleTimeString("en-US", {
    hour12: false,
    fractionalSecondDigits: 3,
  });

  return (
    <div className="border-b border-ui-divider/30">
      <div
        className={`flex items-start gap-2 px-3 py-1 hover:bg-ui-panel/50 ${
          hasPayload ? "cursor-pointer" : ""
        }`}
        onClick={hasPayload ? () => setOpen(!open) : undefined}
        onKeyDown={
          hasPayload
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") setOpen(!open);
              }
            : undefined
        }
        role={hasPayload ? "button" : undefined}
        tabIndex={hasPayload ? 0 : undefined}
      >
        <span className="text-ui-subtle shrink-0 w-[72px]">{time}</span>
        {hasPayload ? (
          <span className="shrink-0 mt-0.5 text-ui-subtle">
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
        ) : (
          <Icon size={12} className={`${cfg.color} shrink-0 mt-0.5`} />
        )}
        <span className={`${cfg.color} shrink-0 w-[88px] font-semibold`}>
          {cfg.label}
        </span>
        <span className="text-ui-secondary truncate flex-1">{detail}</span>
        {hasPayload && !open && (
          <span className="text-ui-subtle truncate max-w-[300px] text-[10px]">
            {formatPreview(payload)}
          </span>
        )}
      </div>
      {hasPayload && open && (
        <pre className="mx-3 mb-1 ml-[172px] px-2 py-1.5 bg-ui-panel rounded text-[10px] text-amber-700 dark:text-amber-300/80 overflow-x-auto max-h-32 whitespace-pre-wrap break-all">
          {JSON.stringify(payload, null, 2)}
        </pre>
      )}
    </div>
  );
}

const MIN_HEIGHT = 80;
const DEFAULT_HEIGHT = 224; // ~14rem
const MAX_HEIGHT = 600;

interface SavedStep {
  node_id: string;
  name?: string | null;
  status: string;
  duration_us?: number | null;
  error?: string | null;
}

interface Run {
  trace_id: string;
  started_at: string;
  status: string;
  error?: string | null;
  node_logs?: SavedStep[] | null;
}

export function ExecutionLog() {
  const reactFlow = useReactFlow();
  const logs = useEngineStore((s) => s.logs);
  const clearLogs = useEngineStore((s) => s.clearLogs);
  const nodeInfoMap = useEngineStore((s) => s.nodeInfoMap);
  const [expanded, setExpanded] = useState(false);
  const flowId = useFlowStore((s) => s.flowId);
  const [history, setHistory] = useState<{ flowId: string; runs: Run[] }>({ flowId: "", runs: [] });
  const [selected, setSelected] = useState<string>();
  const [historyError, setHistoryError] = useState(false);
  const terminal = [...logs].reverse().find(({ event }) =>
    event.type === "flow_completed" || event.type === "flow_error" || event.type === "flow_stopped");
  const lastTerminal = terminal?.id;

  useEffect(() => {
    if (!expanded || !flowId) return;
    const controller = new AbortController();
    setHistoryError(false);
    const load = () => api.get(`flows/${flowId}/executions`, { signal: controller.signal })
      .json<{ executions: Run[] }>()
      .then(({ executions }) => {
        if (!controller.signal.aborted) {
          setHistory({ flowId, runs: executions });
          setHistoryError(false);
        }
      })
      .catch(() => { if (!controller.signal.aborted) setHistoryError(true); });
    void load();
    const refresh = window.setInterval(load, 5000);
    return () => { controller.abort(); window.clearInterval(refresh); };
  }, [expanded, flowId, lastTerminal]);

  const runs = history.flowId === flowId ? history.runs : [];
  const run = runs.find((item) => item.trace_id === selected) ?? runs[0];
  const steps = Array.isArray(run?.node_logs) ? run.node_logs : [];
  const events = run ? logs.filter(({ event }) => event.trace_id === run.trace_id) : logs;
  const failed = [...events].reverse().find(({ event }) => event.type === "node_error");
  const failedNode = failed?.event.node_id ? nodeInfoMap[failed.event.node_id] : undefined;

  function jumpToNode(canvasId: string) {
    useUIStore.getState().openConfigPanel(canvasId);
    void reactFlow.fitView({ nodes: [{ id: canvasId }], maxZoom: 1.2, duration: 250 });
  }
  const [height, setHeight] = useState(DEFAULT_HEIGHT);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const startY = useRef(0);
  const startHeight = useRef(0);

  const resolve = useCallback(
    (uuid: string): NodeInfo | undefined => nodeInfoMap[uuid],
    [nodeInfoMap],
  );

  // Auto-scroll to bottom when new logs arrive
  const logCount = logs.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: logCount triggers scroll on new logs
  useEffect(() => {
    if (scrollRef.current && !steps.length && !selected) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logCount, expanded, run?.trace_id, steps.length, selected]);

  // Drag-to-resize handler
  const onDragStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      dragging.current = true;
      startY.current = e.clientY;
      startHeight.current = height;

      const onMove = (ev: MouseEvent) => {
        if (!dragging.current) return;
        // Dragging up = increasing height (Y decreases)
        const delta = startY.current - ev.clientY;
        setHeight(
          Math.min(
            MAX_HEIGHT,
            Math.max(MIN_HEIGHT, startHeight.current + delta),
          ),
        );
      };
      const onUp = () => {
        dragging.current = false;
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    },
    [height],
  );



  return (
    <div className="border-t border-ui-line bg-ui-page flex flex-col">
      {/* Drag handle to resize */}
      {expanded && (
        <div
          onMouseDown={onDragStart}
          className="h-1 cursor-ns-resize hover:bg-accent-500/40 transition-colors bg-transparent shrink-0"
          title="Drag to resize"
        />
      )}

      {/* Header */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-ui-panel border-b border-ui-divider shrink-0">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-2 text-xs text-ui-muted hover:text-ui-text transition-colors"
        >
          {expanded ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
          <span className="font-medium">Runs</span>
          <span className="text-ui-subtle">{terminal ? EVENT_CONFIG[terminal.event.type]?.label : ""}</span>
        </button>
        <button
          type="button"
          onClick={clearLogs}
          className="p-1 hover:bg-ui-surface rounded transition-colors"
          title="Clear logs"
        >
          <Trash2 size={12} className="text-ui-subtle" />
        </button>
      </div>

      {/* Log entries */}
      {expanded && (
        <div
          ref={scrollRef}
          className="overflow-y-auto font-mono text-[11px]"
          style={{ height }}
        >
          <div className="flex flex-wrap items-center gap-3 border-b border-ui-divider p-3 font-sans text-xs">
            {runs.length > 0 && (
              <select aria-label="Select run" value={run?.trace_id ?? ""} onChange={(event) => setSelected(event.target.value)}
                className="rounded-md border border-ui-line bg-ui-panel px-2 py-1.5">
                {runs.map((item) => <option key={item.trace_id} value={item.trace_id}>
                  {new Date(item.started_at).toLocaleString()} · {item.status}
                </option>)}
              </select>
            )}
            {historyError && <span role="alert">Could not load run history.</span>}
            {!run && !events.length && !historyError && <span>No runs to show.</span>}
            {(failed?.event.error || run?.error) && <span className="text-red-700 dark:text-red-400">{failed?.event.error ?? run?.error}</span>}
            {steps.length === 0 && failedNode && (
              <button type="button" className="rounded-md border border-ui-line px-2 py-1"
                onClick={() => jumpToNode(failedNode.canvasId)}>Go to {failedNode.label}</button>
            )}
          </div>
          {steps.length > 0 ? (
            <ul aria-label="Saved run steps" className="divide-y divide-ui-divider font-sans text-xs">
              {steps.map((step) => {
                const node = nodeInfoMap[step.node_id];
                const canvasId = node?.canvasId;
                return (
                  <li key={step.node_id} className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-medium text-ui-strong">{step.name ?? node?.label ?? "Unknown node"}</span>
                      <span className={step.status === "error" ? "font-medium text-red-700 dark:text-red-400" : "capitalize text-ui-muted"}>
                        {step.status === "error" ? "Failed" : step.status}
                      </span>
                      {step.duration_us != null && <span className="text-ui-muted">{(step.duration_us / 1000).toFixed(1)} ms</span>}
                      {canvasId && (
                        <button type="button" className="ml-auto rounded-md border border-ui-line px-2 py-1 hover:bg-ui-hover"
                          onClick={() => jumpToNode(canvasId)}>Go to node</button>
                      )}
                    </div>
                    {step.error && <p className="mt-1.5 whitespace-pre-wrap break-words text-red-700 dark:text-red-400">{step.error}</p>}
                  </li>
                );
              })}
            </ul>
          ) : run && !events.some(({ event }) => !!event.node_id) && run.status !== "running" && (
            <p className="px-3 py-2 font-sans text-ui-muted">No saved step details for this run.</p>
          )}
          {events.map((entry) => (
            <LogEntry key={entry.id} entry={entry} resolve={resolve} />
          ))}
        </div>
      )}
    </div>
  );
}
