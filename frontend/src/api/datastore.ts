import { api } from "./client";

export interface Datastore {
	id: string;
	name: string;
}

export interface DatastoreEntry {
	key: string;
	value_json: string;
}

interface EntryPage {
	entries: DatastoreEntry[];
	next: string | null;
}

export const datastoreApi = {
	list: (signal?: AbortSignal) =>
		api.get("datastores", { signal }).json<Datastore[]>(),
	create: (name: string) =>
		api.post("datastores", { json: { name } }).json<Datastore>(),
	remove: (id: string) => api.delete(`datastores/${id}`, { retry: 0 }),
	entries: (id: string, after?: string, signal?: AbortSignal) =>
		api
			.get(`datastores/${id}/entries`, {
				searchParams: after ? { after } : undefined,
				signal,
			})
			.json<EntryPage>(),
	put: (id: string, key: string, json: string) =>
		api.put(`datastores/${id}/entries`, {
			headers: { "Content-Type": "application/json" },
			body: `{"key":${JSON.stringify(key)},"value":${json}}`,
		}),
	deleteEntry: (id: string, key: string) =>
		api.delete(`datastores/${id}/entries`, { searchParams: { key }, retry: 0 }),
};
