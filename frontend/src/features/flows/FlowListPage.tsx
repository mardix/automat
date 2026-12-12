import { ConsoleNav } from "@/components/layout/ConsoleNav";
import { flowsApi } from "@/api/flows";
import { extractErrorMessage } from "@/lib/extractError";
import { formInputClass } from "@/lib/styles";
import { useFlowListStore } from "@/stores/flowListStore";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpRight,
  Boxes,
  Clock,
  Download,
  Folder,
  FolderPlus,
  FolderOpen,
  LayoutGrid,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  Workflow,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

/** Badge colors per (last-execution) status. */
const STATUS_BADGE: Record<string, string> = {
  running: "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400",
  completed:
    "bg-green-50 text-green-700 dark:bg-green-950/60 dark:text-green-400",
  error: "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400",
  stopped:
    "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400",
};

function statusBadgeClass(status: string): string {
  return STATUS_BADGE[status] ?? "bg-ui-surface text-ui-subtle";
}

function downloadExport(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function filenamePart(name: string) {
  return name.replace(/[/\\:*?"<>|]/g, "_").trim() || "workflows";
}

function countItems(count: number, singular: string) {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

export function FlowListPage() {
  const {
    flows,
    folders,
    loading,
    error,
    fetchFlows,
    createFlow,
    deleteFlow,
    createFolder,
    moveFlow,
  } = useFlowListStore();
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [folderFilter, setFolderFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [folderName, setFolderName] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [movingFlowId, setMovingFlowId] = useState<string | null>(null);
  const [organizationError, setOrganizationError] = useState<string | null>(
    null,
  );
  const [transfer, setTransfer] = useState<"importing" | "exporting" | null>(
    null,
  );
  const [transferMessage, setTransferMessage] = useState<{
    text: string;
    error?: boolean;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchFlows();
  }, [fetchFlows]);

  const query = search.trim().toLowerCase();
  const folderNames = new Map(
    folders.map((folder) => [folder.id, folder.name]),
  );
  const visibleFlows = flows.filter((flow) => {
    if (query) {
      return (
        flow.name.toLowerCase().includes(query) ||
        flow.description.toLowerCase().includes(query)
      );
    }
    return (
      folderFilter === "all" || (flow.folder_id ?? "unfiled") === folderFilter
    );
  });

  const handleCreateFolder = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = folderName?.trim();
    if (!name || creatingFolder) return;
    setOrganizationError(null);
    setCreatingFolder(true);
    try {
      setFolderFilter(await createFolder(name));
      setSearch("");
      setFolderName(null);
    } catch (err) {
      setOrganizationError(
        await extractErrorMessage(err, "Could not create folder"),
      );
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleMove = async (id: string, folderId: string | null) => {
    if (movingFlowId) return;
    setOrganizationError(null);
    setMovingFlowId(id);
    try {
      await moveFlow(id, folderId);
    } catch (err) {
      setOrganizationError(
        await extractErrorMessage(err, "Could not move flow"),
      );
    } finally {
      setMovingFlowId(null);
    }
  };

  const handleCreate = async () => {
    if (!newName.trim()) return;
    const id = await createFlow(newName.trim());
    setShowCreate(false);
    setNewName("");
    navigate(`/flow/${id}`);
  };

  const handleExport = async (
    e: React.MouseEvent,
    flowId: string,
    flowName: string,
  ) => {
    e.stopPropagation();
    setTransferMessage(null);
    try {
      const data = await flowsApi.export(flowId);
      downloadExport(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
        `${filenamePart(flowName)}.automat.json`,
      );
    } catch (error) {
      setTransferMessage({
        text: await extractErrorMessage(error, "Could not export workflow"),
        error: true,
      });
    }
  };

  const handleBundleExport = async (folderId?: string) => {
    setTransfer("exporting");
    setTransferMessage(null);
    try {
      const name = folderId
        ? (folderNames.get(folderId) ?? "folder")
        : "all-workflows";
      downloadExport(
        await flowsApi.exportBundle(folderId),
        `${filenamePart(name)}.automat.json`,
      );
    } catch (error) {
      setTransferMessage({
        text: await extractErrorMessage(error, "Could not export workflows"),
        error: true,
      });
    } finally {
      setTransfer(null);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setTransfer("importing");
    setTransferMessage(null);
    try {
      if (file.size > 50 * 1024 * 1024) {
        throw new Error("Workflow files must be 50 MB or smaller.");
      }
      const data = JSON.parse(await file.text());
      if (data?.export_format === 2 && Array.isArray(data.workflows)) {
        const result = await flowsApi.importBundle(data);
        setFolderFilter("all");
        setSearch("");
        await fetchFlows();
        setTransferMessage({
          text: `Imported ${countItems(result.workflows, "workflow")}, ${countItems(result.folders, "folder")}, and ${countItems(result.custom_nodes, "custom node")}. Reconnect credentials before deploying.`,
        });
      } else if (data?.flow) {
        const result = await flowsApi.import(data);
        await fetchFlows();
        navigate(`/flow/${result.id}`);
      } else {
        throw new Error("Choose an Automat workflow or workflow bundle.");
      }
    } catch (error) {
      setTransferMessage({
        text: await extractErrorMessage(error, "Could not import workflows"),
        error: true,
      });
    } finally {
      setTransfer(null);
    }
  };

  return (
    <div className="min-h-screen bg-ui-page text-ui-strong">
      <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImport} />

      <ConsoleNav />


      <main className="mx-auto max-w-7xl px-5 pb-14 pt-8 sm:px-8 sm:pt-11">
        <section className="relative mb-6 overflow-hidden rounded-xl bg-slate-800 px-5 py-5 text-slate-50 shadow-sm sm:px-7 sm:py-6">
          <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="max-w-2xl">
              <div className="mb-1.5 flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.14em] text-slate-300"><span className="size-1.5 rounded-full bg-emerald-300" /> Build, Organize and Run Flow</div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Automat Workflows</h1>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2.5">
              <button type="button" onClick={() => fileInputRef.current?.click()} disabled={transfer !== null} className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/5 px-4 py-2.5 text-sm font-medium text-slate-100 transition-colors hover:bg-white/10 disabled:opacity-50"><Upload size={15} />{transfer === "importing" ? "Importing…" : "Import"}</button>
              <button type="button" onClick={() => setShowCreate(true)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-200 px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-sm transition-colors hover:bg-emerald-100"><Plus size={16} />New workflow</button>
            </div>
          </div>
        </section>

        {showCreate && (
          <section className="mb-7 rounded-xl border border-ui-line bg-ui-panel p-5 shadow-sm" aria-labelledby="create-flow-title">
            <div className="mb-3 flex items-center justify-between gap-3"><div><h2 id="create-flow-title" className="text-sm font-semibold text-ui-strong">Create a workflow</h2><p className="mt-1 text-xs text-ui-muted">Give it a name. You can add steps in the editor.</p></div><button type="button" onClick={() => setShowCreate(false)} className="rounded-md px-2 py-1 text-sm text-ui-muted hover:bg-ui-surface">Cancel</button></div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input autoFocus type="text" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleCreate()} placeholder="For example, Daily support summary" className={`${formInputClass} min-w-0 flex-1`} />
              <button type="button" onClick={handleCreate} disabled={!newName.trim()} className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-700 disabled:cursor-not-allowed disabled:opacity-50"><Plus size={15} />Create workflow</button>
            </div>
          </section>
        )}

        <section className="rounded-2xl border border-ui-divider bg-ui-panel shadow-sm">
          <div className="border-b border-ui-divider px-5 py-5 sm:px-6">
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
              <div><div className="flex items-center gap-2"><LayoutGrid size={17} className="text-ui-muted" /><h2 className="text-lg font-semibold tracking-tight text-ui-strong">Your workflows</h2></div><p className="mt-1 text-sm text-ui-muted">Find a flow, choose a folder, or pick up where you left off.</p></div>
              <label className="relative block w-full lg:max-w-sm">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ui-subtle" aria-hidden />
                <input type="search" aria-label="Search workflows across all folders" placeholder="Search all workflows…" value={search} onChange={(e) => setSearch(e.target.value)} className={`${formInputClass} pl-9`} />
              </label>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setFolderFilter("all")} className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${folderFilter === "all" ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900" : "bg-ui-surface text-ui-secondary hover:bg-ui-hover"}`}><Boxes size={13} />All workflows <span className={folderFilter === "all" ? "text-slate-300 dark:text-slate-600" : "text-ui-subtle"}>{flows.length}</span></button>
              <button type="button" onClick={() => setFolderFilter("unfiled")} className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${folderFilter === "unfiled" ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900" : "bg-ui-surface text-ui-secondary hover:bg-ui-hover"}`}><FolderOpen size={13} />Unfiled <span className={folderFilter === "unfiled" ? "text-slate-300 dark:text-slate-600" : "text-ui-subtle"}>{flows.filter((flow) => !flow.folder_id).length}</span></button>
              {folders.map((folder) => <button key={folder.id} type="button" onClick={() => setFolderFilter(folder.id)} className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${folderFilter === folder.id ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900" : "bg-ui-surface text-ui-secondary hover:bg-ui-hover"}`}><Folder size={13} />{folder.name}<span className={folderFilter === folder.id ? "text-slate-300 dark:text-slate-600" : "text-ui-subtle"}>{flows.filter((flow) => flow.folder_id === folder.id).length}</span></button>)}
              {!query && <button type="button" onClick={() => { setOrganizationError(null); setFolderName(""); }} disabled={loading || !!error || folderName !== null} className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-ui-line px-3 py-1.5 text-xs text-ui-muted transition-colors hover:bg-ui-surface disabled:opacity-50"><FolderPlus size={13} />New folder</button>}
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ui-divider pt-3">
              <div className="flex flex-wrap items-center gap-2">
                {folderNames.has(folderFilter) && !query && <button type="button" disabled={transfer !== null} onClick={() => handleBundleExport(folderFilter)} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-ui-muted transition-colors hover:bg-ui-surface hover:text-ui-text disabled:opacity-50"><Download size={13} />Export folder</button>}
                <button type="button" disabled={transfer !== null || loading || !!error} onClick={() => handleBundleExport()} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-ui-muted transition-colors hover:bg-ui-surface hover:text-ui-text disabled:opacity-50"><ArrowDownToLine size={13} />Export all</button>
                {transfer === "exporting" && <output className="text-xs text-ui-muted">Preparing export…</output>}
              </div>
              <span className="text-xs text-ui-subtle">{query ? `${visibleFlows.length} result${visibleFlows.length === 1 ? "" : "s"}` : `${visibleFlows.length} workflow${visibleFlows.length === 1 ? "" : "s"}`}</span>
            </div>
          </div>

          {(transferMessage || organizationError) && <div className="px-5 pt-4 sm:px-6">{transferMessage && (transferMessage.error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{transferMessage.text}</p> : <output className="block rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">{transferMessage.text}</output>)}{organizationError && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{organizationError}</p>}</div>}

          {folderName !== null && <form onSubmit={handleCreateFolder} className="mx-5 mt-4 flex flex-col gap-2 rounded-lg border border-ui-line bg-ui-surface p-3 sm:mx-6 sm:flex-row"><label className="min-w-0 flex-1"><span className="sr-only">Folder name</span><input autoFocus value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="Name this project folder" maxLength={100} disabled={creatingFolder} className={formInputClass} /></label><button type="submit" disabled={creatingFolder || !folderName.trim()} className="rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-700 disabled:opacity-50">{creatingFolder ? "Creating…" : "Create folder"}</button><button type="button" disabled={creatingFolder} onClick={() => { setOrganizationError(null); setFolderName(null); }} className="rounded-lg px-3 py-2 text-sm text-ui-muted hover:bg-ui-hover">Cancel</button></form>}

          {loading ? <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-sm text-ui-muted"><span className="size-7 animate-spin rounded-full border-2 border-ui-line border-t-slate-500" />Loading your workflows…</div> : error ? <div className="px-6 py-16 text-center"><p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p><button type="button" onClick={fetchFlows} className="mt-3 text-sm font-medium text-accent-700 dark:text-accent-400">Try again</button></div> : flows.length === 0 && !query && folderFilter === "all" ? (
            <div className="mx-auto flex max-w-lg flex-col items-center px-6 py-16 text-center sm:py-20"><div className="mb-5 grid size-14 place-items-center rounded-2xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-200"><Workflow size={25} /></div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-ui-subtle">A clean slate</p><h3 className="mt-2 text-xl font-semibold tracking-tight text-ui-strong">Create your first workflow</h3><p className="mt-2 text-sm leading-6 text-ui-muted">Connect a trigger to the steps you need. You can also import an existing Automat workflow.</p><div className="mt-5 flex flex-wrap justify-center gap-2"><button type="button" onClick={() => setShowCreate(true)} className="inline-flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-700"><Plus size={15} />New workflow</button><button type="button" onClick={() => fileInputRef.current?.click()} disabled={transfer !== null} className="inline-flex items-center gap-2 rounded-lg border border-ui-line px-4 py-2.5 text-sm text-ui-secondary hover:bg-ui-surface"><Upload size={15} />Import workflow</button></div></div>
          ) : visibleFlows.length === 0 ? <div className="px-6 py-16 text-center"><div className="mx-auto mb-3 grid size-11 place-items-center rounded-xl bg-ui-surface text-ui-muted"><Search size={19} /></div><p className="text-sm font-medium text-ui-text">{query ? "No matching workflows" : "This folder is empty"}</p><p className="mt-1 text-xs text-ui-muted">{query ? "Try another name or search term." : "Move a workflow here or create a new one."}</p>{!query && <button type="button" onClick={() => setShowCreate(true)} className="mt-4 text-sm font-medium text-accent-700 hover:underline dark:text-accent-300">Create workflow <ArrowUpRight className="ml-1 inline" size={14} /></button>}</div> : (
            <div className="divide-y divide-ui-divider">
              {visibleFlows.map((flow) => <article key={flow.id} className="group relative flex flex-col gap-4 px-5 py-4 transition-colors hover:bg-ui-surface/60 sm:flex-row sm:items-center sm:px-6">
                <button type="button" onClick={() => navigate(`/flow/${flow.id}`)} aria-label={`Open flow ${flow.name}`} className="absolute inset-0 z-0 cursor-pointer" />
                <div className="relative z-10 pointer-events-none grid size-11 shrink-0 place-items-center rounded-xl border border-ui-line bg-ui-surface text-slate-600 dark:text-slate-300"><Workflow size={19} /></div>
                <div className="relative z-10 pointer-events-none min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h3 className="truncate text-sm font-semibold text-ui-text group-hover:text-ui-strong">{flow.name}</h3><span className={`rounded-full px-2 py-0.5 text-[10px] font-medium capitalize ${statusBadgeClass(flow.status)}`}>{flow.status}</span></div><div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ui-subtle">{(query || folderFilter === "all") && <span className="inline-flex items-center gap-1"><Folder size={11} />{folderNames.get(flow.folder_id ?? "") ?? "Unfiled"}</span>}<span>{flow.nodes} nodes · {flow.edges} connections</span><span className="inline-flex items-center gap-1"><Clock size={11} />Updated {new Date(flow.updated_at).toLocaleDateString()}</span>{flow.last_run_at && <span className="inline-flex items-center gap-1"><Play size={10} />Ran {new Date(flow.last_run_at).toLocaleString()}</span>}</div></div>
                <div className="relative z-10 flex flex-wrap items-center gap-2 sm:justify-end">
                  {folders.length > 0 && <select aria-label={`Move workflow ${flow.name} to folder`} value="" disabled={movingFlowId !== null} onChange={(e) => handleMove(flow.id, e.target.value === "unfiled" ? null : e.target.value)} className="max-w-40 rounded-lg border border-ui-line bg-ui-panel px-2.5 py-2 text-xs text-ui-secondary disabled:opacity-50"><option value="" disabled>{movingFlowId === flow.id ? "Moving…" : "Move to…"}</option>{flow.folder_id && <option value="unfiled">Unfiled</option>}{folders.filter((folder) => folder.id !== flow.folder_id).map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}</select>}
                  <button type="button" onClick={(e) => handleExport(e, flow.id, flow.name)} className="rounded-lg border border-ui-line bg-ui-panel p-2 text-ui-muted transition-colors hover:bg-ui-hover hover:text-ui-text" title="Export workflow" aria-label={`Export ${flow.name}`}><Download size={14} /></button>
                  <button type="button" onClick={(e) => { e.stopPropagation(); setDeleteTarget({ id: flow.id, name: flow.name }); }} className="rounded-lg border border-ui-line bg-ui-panel p-2 text-ui-muted transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-900 dark:hover:bg-red-950/40 dark:hover:text-red-300" title="Delete workflow" aria-label={`Delete ${flow.name}`}><Trash2 size={14} /></button>
                  <span className="hidden pl-1 text-ui-subtle transition-transform group-hover:translate-x-0.5 sm:inline"><ArrowUpRight size={16} /></span>
                </div>
              </article>)}
            </div>
          )}
        </section>
      </main>

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="bg-ui-panel border border-ui-line rounded-lg p-6 max-w-sm w-full mx-4 shadow-xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-900/30 flex items-center justify-center">
                <AlertTriangle
                  size={20}
                  className="text-red-700 dark:text-red-400"
                />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-ui-text">
                  Delete Flow
                </h3>
                <p className="text-xs text-ui-muted mt-0.5">
                  This action cannot be undone
                </p>
              </div>
            </div>
            <p className="text-sm text-ui-secondary mb-6">
              Are you sure you want to delete{" "}
              <span className="font-medium text-ui-strong">
                "{deleteTarget.name}"
              </span>
              ?
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm text-ui-muted hover:bg-ui-surface rounded-md transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteFlow(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-md transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
