import { flowsApi } from "@/api/flows";
import { extractErrorMessage } from "@/lib/extractError";
import { useEngineStore } from "@/hooks/useEngineSocket";
import { useFlowStore } from "@/stores/flowStore";
import { useReactFlow } from "@xyflow/react";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  Loader2,
  Play,
  Save,
  Square,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

export function Header() {
  const flowName = useFlowStore((s) => s.flowName);
  const flowId = useFlowStore((s) => s.flowId);
  const saving = useFlowStore((s) => s.saving);
  const dirty = useFlowStore((s) => s.dirty);
  const saveError = useFlowStore((s) => s.saveError);
  const loadError = useFlowStore((s) => s.loadError);
  const saveFlow = useFlowStore((s) => s.saveFlow);
  const setFlowName = useFlowStore((s) => s.setFlowName);
  const running = useEngineStore((s) => s.running);
  const deployed = useFlowStore((s) => s.deployed);
  const setDeployed = useFlowStore((s) => s.setDeployed);
  // A deployed workflow can be idle between runs.
  const canStop = running || deployed;
  const wsConnected = useEngineStore((s) => s.connected);
  const reactFlow = useReactFlow();

  const [editing, setEditing] = useState(false);
  const [deployError, setDeployError] = useState<string | null>(null);
  const [editValue, setEditValue] = useState(flowName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const handleSave = useCallback(() => {
    const viewport = reactFlow.getViewport();
    saveFlow(viewport);
  }, [reactFlow, saveFlow]);

  const commitRename = () => {
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== flowName) {
      setFlowName(trimmed);
    }
    setEditing(false);
  };

  return (
    <header className="min-h-12 shrink-0 bg-ui-panel border-b border-ui-divider flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1 sm:px-4">
      {/* Left: nav + flow name */}
      <div className="flex items-center gap-3">
        <Link
          to="/"
          aria-label="Back to workflows"
          className="p-1 hover:bg-ui-hover rounded transition-colors"
        >
          <ChevronLeft size={18} className="text-ui-muted" />
        </Link>
        <div className="flex items-center gap-2">
          {editing ? (
            <input
              ref={inputRef}
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") {
                  setEditValue(flowName);
                  setEditing(false);
                }
              }}
              className="text-sm font-medium text-ui-text bg-ui-surface border border-ui-input
                rounded px-2 py-0.5 outline-none focus:border-accent-500 w-48"
            />
          ) : (
            <span
              className="text-sm font-medium text-ui-text cursor-pointer hover:text-ui-strong
                px-2 py-0.5 rounded hover:bg-ui-surface transition-colors"
              onDoubleClick={() => {
                setEditValue(flowName);
                setEditing(true);
              }}
              title="Double-click to rename"
            >
              {flowName}
            </span>
          )}
          {dirty && (
            <span className="text-[10px] text-amber-700 dark:text-amber-400 ml-1">
              (unsaved)
            </span>
          )}
        </div>

        {/* Connection status */}
        <div className="hidden sm:flex items-center gap-1.5 ml-3">
          <div
            className={`w-1.5 h-1.5 rounded-full ${wsConnected ? "bg-green-500" : "bg-red-500"}`}
          />
          <span className="text-[10px] text-ui-subtle">
            {wsConnected ? "Connected" : "Disconnected"}
          </span>
        </div>

        {deployed && (
          <span
            className="ml-2 px-1.5 py-0.5 text-[10px] font-medium rounded bg-green-900/40 text-green-700 dark:text-green-400 border border-green-800"
            title="Triggers are live. Stop to turn them off."
          >
            Deployed
          </span>
        )}
      </div>

      {/* Right: actions */}
      <div className="flex items-center gap-2">
        {deployError && (
          <div role="alert" className="max-w-sm rounded-md border border-red-700 bg-red-900/20 px-2 py-1 text-xs text-red-700 dark:text-red-300">
            {deployError}
          </div>
        )}
        {loadError && (
          <div
            role="alert"
            className="flex items-center gap-1.5 max-w-xs px-2 py-1 text-xs text-red-700 dark:text-red-300
              bg-red-900/20 border border-red-700 rounded-md"
            title={loadError}
          >
            <AlertTriangle
              size={14}
              className="text-red-700 dark:text-red-400 flex-shrink-0"
              aria-hidden="true"
            />
            <span className="truncate">Load failed: {loadError}</span>
          </div>
        )}
        {saveError && (
          <div
            role="alert"
            className="flex items-center gap-1.5 max-w-xs px-2 py-1 text-xs text-red-700 dark:text-red-300
              bg-red-900/20 border border-red-700 rounded-md"
            title={saveError}
          >
            <AlertTriangle
              size={14}
              className="text-red-700 dark:text-red-400 flex-shrink-0"
              aria-hidden="true"
            />
            <span className="truncate">Save failed: {saveError}</span>
          </div>
        )}
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || !dirty}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md transition-colors ${
            dirty
              ? "border border-ui-line bg-ui-surface text-ui-strong hover:bg-ui-hover"
              : "text-ui-subtle hover:bg-ui-hover"
          } ${saving ? "opacity-60 cursor-wait" : ""}`}
        >
          {saving ? (
            <Loader2 size={14} className="animate-spin" />
          ) : !dirty ? (
            <Check size={14} />
          ) : (
            <Save size={14} />
          )}
          <span>{saving ? "Saving..." : dirty ? "Save" : "Saved"}</span>
        </button>
        <button
          type="button"
          disabled={running || saving || !flowId}
          className="rounded-md border border-ui-line px-3 py-1.5 text-xs text-ui-secondary hover:bg-ui-hover disabled:opacity-50"
          onClick={async () => {
            if (!flowId) return;
            setDeployError(null);
            if (dirty) {
              await saveFlow(reactFlow.getViewport());
              if (useFlowStore.getState().saveError) return;
            }
            try {
              const res = await flowsApi.start(flowId, true);
              if (res.node_map) useEngineStore.getState().setNodeMap(res.node_map);
            } catch (err) {
              setDeployError(await extractErrorMessage(err, "Could not run workflow."));
            }
          }}
        >Run once</button>
        <button
          type="button"
          disabled={running || !flowId}
          onClick={async () => {
            if (!flowId) return;
            setDeployError(null);
            if (dirty) {
              await saveFlow(reactFlow.getViewport());
              if (useFlowStore.getState().saveError) return;
            }
            try {
              // Clear old mapping so new events get queued until fresh map arrives
              useEngineStore.getState().setNodeMap({});
              const res = await flowsApi.start(flowId);
              setDeployed(res.status === "deployed");
              if (res.node_map) {
                useEngineStore.getState().setNodeMap(res.node_map);
              }
              // Log registered routes for visibility
              if (res.routes && res.routes.length > 0) {
                const port =
                  window.location.port === "5173"
                    ? "7080"
                    : window.location.port;
                const base = `${window.location.protocol}//${window.location.hostname}:${port}`;
                const routeList = res.routes
                  .map(
                    (r: { method: string; path: string }) =>
                      `  ${r.method} ${base}${r.path}`,
                  )
                  .join("\n");
                useEngineStore.getState().addLog({
                  type: "routes_registered",
                  flow_id: flowId,
                  routes: routeList,
                } as never);
              }
            } catch (err) {
              setDeployError(await extractErrorMessage(err, "Could not deploy workflow."));
            }
          }}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md transition-colors ${
            running
              ? "bg-ui-surface text-ui-muted cursor-wait"
              : "bg-accent-700 hover:bg-accent-800 text-white"
          }`}
        >
          {running ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Play size={14} />
          )}
          <span>{running ? "Running..." : "Deploy"}</span>
        </button>
        <button
          type="button"
          disabled={!canStop || !flowId}
          title={
            deployed ? "Stop the workflow and turn off its triggers" : undefined
          }
          onClick={async () => {
            if (!flowId) return;
            try {
              await flowsApi.stop(flowId);
              setDeployed(false);
            } catch (err) {
              console.error("Stop failed:", err);
            }
          }}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md transition-colors ${
            canStop
              ? "text-red-700 dark:text-red-300 hover:bg-red-900/30"
              : "text-ui-subtle cursor-not-allowed"
          }`}
        >
          <Square size={14} />
          <span>Stop</span>
        </button>
      </div>
    </header>
  );
}
