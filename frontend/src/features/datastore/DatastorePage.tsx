import { ConsoleNav } from "@/components/layout/ConsoleNav";
import {
	type Datastore,
	type DatastoreEntry,
	datastoreApi,
} from "@/api/datastore";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { extractErrorMessage } from "@/lib/extractError";
import { formInputClass } from "@/lib/styles";
import { Database, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";

const primary =
	"inline-flex items-center justify-center gap-2 rounded-lg bg-slate-700 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50";
const secondary =
	"inline-flex items-center justify-center gap-2 rounded-lg border border-ui-line px-3 py-2 text-sm text-ui-secondary hover:bg-ui-surface disabled:opacity-50";

export function DatastorePage() {
	const [stores, setStores] = useState<Datastore[] | null>(null);
	const [selectedId, setSelectedId] = useState<string>();
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [reload, setReload] = useState(0);
	const [deleteStore, setDeleteStore] = useState<Datastore>();

	useEffect(() => {
		const controller = new AbortController();
		datastoreApi.list(controller.signal).then(
			(items) => {
				if (!controller.signal.aborted) setStores(items);
			},
			async (err) => {
				const message = await extractErrorMessage(
					err,
					"Could not load datastores.",
				);
				if (!controller.signal.aborted) setError(message);
			},
		);
		return () => controller.abort();
	}, [reload]);

	const selected =
		stores?.find((store) => store.id === selectedId) ?? stores?.[0];

	async function create(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!name.trim() || busy) return;
		setBusy(true);
		setError("");
		try {
			const store = await datastoreApi.create(name.trim());
			setStores((items) =>
				[...(items ?? []), store].sort((a, b) => a.name.localeCompare(b.name)),
			);
			setSelectedId(store.id);
			setName("");
		} catch (err) {
			setError(await extractErrorMessage(err, "Could not create datastore."));
		} finally {
			setBusy(false);
		}
	}

	async function remove(store: Datastore) {
		if (busy) return;
		setBusy(true);
		setError("");
		try {
			await datastoreApi.remove(store.id);
			setStores((items) => items?.filter((item) => item.id !== store.id) ?? []);
		} catch (err) {
			setError(await extractErrorMessage(err, "Could not delete datastore."));
		} finally {
			setDeleteStore(undefined);
			setBusy(false);
		}
	}

	return (
		<div className="min-h-screen bg-ui-page">
			<ConsoleNav />

			<main className="mx-auto max-w-7xl px-5 py-8 sm:px-8">
				<h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight text-ui-strong">
					<Database size={22} className="text-ui-muted" /> Datastore
				</h1>
				<p className="mb-6 mt-2 text-sm text-ui-muted">
					Store JSON values by key and reuse them across workflows. Keep
					credentials in the{" "}
					<Link to="/vault" className="font-medium underline">
						Vault
					</Link>
					.
				</p>
				{error && (
					<p
						role="alert"
						className="mb-4 text-sm text-red-700 dark:text-red-400"
					>
						{error}
					</p>
				)}
				{stores === null ? (
					error ? (
						<button
							type="button"
							className={secondary}
							onClick={() => {
								setError("");
								setReload((version) => version + 1);
							}}
						>
							Retry
						</button>
					) : (
						<p role="status" className="text-sm text-ui-muted">
							Loading datastores…
						</p>
					)
				) : (
					<div className="grid items-start gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
						<aside className="min-w-0 rounded-xl border border-ui-divider bg-ui-panel p-4">
							<h2 className="mb-3 text-sm font-semibold">Datastores</h2>
							{stores.length > 0 && (
								<nav aria-label="Choose a datastore" className="mb-4 space-y-1">
									{stores.map((store) => (
										<button
											key={store.id}
											type="button"
											aria-current={selected?.id === store.id}
											onClick={() => setSelectedId(store.id)}
											className={`w-full truncate rounded-md px-3 py-2 text-left text-sm hover:bg-ui-surface ${selected?.id === store.id ? "bg-ui-surface font-semibold text-ui-strong" : "text-ui-muted"}`}
											title={store.name}
										>
											{store.name}
										</button>
									))}
								</nav>
							)}
							<form className="space-y-2" onSubmit={create}>
								<label
									className="block text-xs font-medium text-ui-muted"
									htmlFor="datastore-name"
								>
									New datastore
								</label>
								<input
									id="datastore-name"
									className={formInputClass}
									maxLength={100}
									value={name}
									onChange={(event) => setName(event.target.value)}
									placeholder="e.g. Order tracking"
									required
								/>
								<button
									className={secondary}
									disabled={busy || !name.trim()}
									type="submit"
								>
									<Plus size={15} /> Create
								</button>
							</form>
						</aside>
						{selected ? (
							<EntryPanel
								key={selected.id}
								store={selected}
								onDelete={() => setDeleteStore(selected)}
							/>
						) : (
							<section className="rounded-xl border border-dashed border-ui-line px-6 py-12 text-center">
								<h2 className="text-base font-semibold">
									Create your first datastore
								</h2>
								<p className="mt-2 text-sm text-ui-muted">
									Choose a name, then add entries or write to it from a
									workflow.
								</p>
							</section>
						)}
					</div>
				)}
				{deleteStore && (
					<ConfirmDialog
						open
						title="Delete datastore?"
						confirmLabel="Delete datastore"
						loading={busy}
						onCancel={() => {
							if (!busy) setDeleteStore(undefined);
						}}
						onConfirm={() => remove(deleteStore)}
					>
						This removes{" "}
						<strong className="break-all">{deleteStore.name}</strong> and all
						its entries.
					</ConfirmDialog>
				)}
			</main>
		</div>
	);
}

function EntryPanel({
	store,
	onDelete,
}: { store: Datastore; onDelete: () => void }) {
	const [entries, setEntries] = useState<DatastoreEntry[] | null>(null);
	const [next, setNext] = useState<string | null>(null);
	const [draft, setDraft] = useState<{
		key: string;
		json: string;
		editing: boolean;
	}>();
	const [deleteKey, setDeleteKey] = useState<string>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [reload, setReload] = useState(0);

	useEffect(() => {
		const controller = new AbortController();
		datastoreApi.entries(store.id, undefined, controller.signal).then(
			(page) => {
				if (controller.signal.aborted) return;
				setEntries(page.entries);
				setNext(page.next);
			},
			async (err) => {
				const message = await extractErrorMessage(
					err,
					"Could not load entries.",
				);
				if (!controller.signal.aborted) setError(message);
			},
		);
		return () => controller.abort();
	}, [store.id, reload]);

	async function loadMore() {
		if (!next || busy) return;
		setBusy(true);
		setError("");
		try {
			const page = await datastoreApi.entries(store.id, next);
			setEntries((items) => [...(items ?? []), ...page.entries]);
			setNext(page.next);
		} catch (err) {
			setError(await extractErrorMessage(err, "Could not load more entries."));
		} finally {
			setBusy(false);
		}
	}

	function refresh() {
		setEntries(null);
		setNext(null);
		setReload((version) => version + 1);
	}

	async function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!draft || !draft.key.trim() || busy) return;
		try {
			JSON.parse(draft.json);
		} catch {
			setError("Enter a valid JSON value.");
			return;
		}
		setBusy(true);
		setError("");
		try {
			await datastoreApi.put(store.id, draft.key, draft.json);
			setDraft(undefined);
			refresh();
		} catch (err) {
			setError(await extractErrorMessage(err, "Could not save entry."));
		} finally {
			setBusy(false);
		}
	}

	async function removeEntry(key: string) {
		if (busy) return;
		setBusy(true);
		setError("");
		try {
			await datastoreApi.deleteEntry(store.id, key);
			setEntries((items) => items?.filter((entry) => entry.key !== key) ?? []);
		} catch (err) {
			setError(await extractErrorMessage(err, "Could not delete entry."));
		} finally {
			setDeleteKey(undefined);
			setBusy(false);
		}
	}

	return (
		<section
			className="min-w-0 rounded-xl border border-ui-divider bg-ui-panel"
			aria-label="Datastore entries"
		>
			<div className="flex flex-wrap items-center justify-between gap-3 border-b border-ui-divider px-5 py-4">
				<h2 className="min-w-0 break-all text-lg font-semibold text-ui-strong">
					{store.name}
				</h2>
				<div className="flex flex-wrap gap-2">
					<button
						type="button"
						className={secondary}
						onClick={onDelete}
						disabled={busy}
					>
						<Trash2 size={15} /> Delete datastore
					</button>
					<button
						type="button"
						className={primary}
						disabled={busy || !!draft}
						onClick={() => {
							setError("");
							setDraft({ key: "", json: "{}", editing: false });
						}}
					>
						<Plus size={15} /> Set entry
					</button>
				</div>
			</div>
			{error && (
				<p
					role="alert"
					className="px-5 pt-4 text-sm text-red-700 dark:text-red-400"
				>
					{error}
				</p>
			)}
			{draft && (
				<form
					onSubmit={save}
					className="space-y-3 border-b border-ui-divider bg-ui-surface/50 px-5 py-4"
				>
					<label className="block space-y-1 text-sm font-medium">
						<span>Key</span>
						<input
							className={formInputClass}
							value={draft.key}
							onChange={(event) =>
								setDraft({ ...draft, key: event.target.value })
							}
							maxLength={200}
							readOnly={draft.editing}
							disabled={busy}
							required
						/>
					</label>
					<label className="block space-y-1 text-sm font-medium">
						<span>JSON value</span>
						<textarea
							className={`${formInputClass} font-mono`}
							value={draft.json}
							onChange={(event) =>
								setDraft({ ...draft, json: event.target.value })
							}
							rows={6}
							spellCheck={false}
							disabled={busy}
							required
						/>
					</label>
					{!draft.editing && (
						<p className="text-xs text-ui-muted">
							If this key already exists, saving will replace its value.
						</p>
					)}
					<div className="flex gap-2">
						<button
							type="submit"
							className={primary}
							disabled={busy || !draft.key.trim()}
						>
							{busy ? "Saving…" : "Save entry"}
						</button>
						<button
							type="button"
							className={secondary}
							disabled={busy}
							onClick={() => {
								setError("");
								setDraft(undefined);
							}}
						>
							Cancel
						</button>
					</div>
				</form>
			)}
			{entries === null ? (
				error ? (
					<button
						type="button"
						className={`${secondary} m-5`}
						onClick={() => {
							setError("");
							refresh();
						}}
					>
						Retry
					</button>
				) : (
					<p role="status" className="p-5 text-sm text-ui-muted">
						Loading entries…
					</p>
				)
			) : entries.length === 0 ? (
				<p className="p-5 text-sm text-ui-muted">No entries in this view.</p>
			) : (
				<ul className="divide-y divide-ui-divider">
					{entries.map((entry) => (
						<li
							key={entry.key}
							className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 sm:flex-nowrap"
						>
							<div className="min-w-0 flex-1">
								<p className="break-all text-sm font-medium">{entry.key}</p>
								<pre className="mt-1 truncate text-xs text-ui-muted">
									{entry.value_json}
								</pre>
							</div>
							<div className="flex gap-2">
								<button
									type="button"
									aria-label={`Edit ${entry.key}`}
									title="Edit entry"
									disabled={busy || !!draft}
									className={secondary}
									onClick={() => {
										setError("");
										setDraft({
											key: entry.key,
											json: entry.value_json,
											editing: true,
										});
									}}
								>
									<Pencil size={14} />
								</button>
								<button
									type="button"
									aria-label={`Delete ${entry.key}`}
									title="Delete entry"
									disabled={busy || !!draft}
									className={secondary}
									onClick={() => setDeleteKey(entry.key)}
								>
									<Trash2 size={14} />
								</button>
							</div>
						</li>
					))}
				</ul>
			)}
			{next && (
				<button
					type="button"
					className={`${secondary} m-5`}
					disabled={busy || !!draft}
					onClick={loadMore}
				>
					Load more
				</button>
			)}
			{deleteKey !== undefined && (
				<ConfirmDialog
					open
					title="Delete entry?"
					confirmLabel="Delete entry"
					loading={busy}
					onCancel={() => {
						if (!busy) setDeleteKey(undefined);
					}}
					onConfirm={() => removeEntry(deleteKey)}
				>
					The value for <strong className="break-all">{deleteKey}</strong> will
					be removed.
				</ConfirmDialog>
			)}
		</section>
	);
}
